"""Replay pinned Python control paths, with block presence and I/O completions as fixtures.
Run in an environment where both Git checkouts are trusted. No accelerator or server needed.
"""

import ast
import dataclasses
import itertools
import json
import math
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import Mock

from revisions import UCM_REF as U_REF
from revisions import VLLM_REF as V_REF

ROOT = Path(sys.argv[3])
UCM, VLLM = sys.argv[1:3]


def load_methods(repo, ref, file, owner, methods, ctx, records=()):
    source = subprocess.check_output(
        ["git", "-C", repo, "show", f"{ref}:{file}"], text=True
    )
    subset = []
    for node in ast.parse(source).body:
        if isinstance(node, ast.ClassDef) and node.name in records:
            subset.append(node)
        if isinstance(node, ast.ClassDef) and node.name == owner:
            node.bases = []
            node.body = [
                fn
                for fn in node.body
                if (isinstance(fn, ast.FunctionDef) and fn.name in methods)
                or (
                    isinstance(fn, ast.AnnAssign)
                    and getattr(fn.target, "id", None)
                    == "supports_fine_grained_hash_lookup"
                )
            ]
            subset.append(node)
        if not owner and isinstance(node, ast.FunctionDef) and node.name in methods:
            subset.append(node)
    ctx.update(
        math=math,
        itertools=itertools,
        dataclass=dataclasses.dataclass,
        field=dataclasses.field,
    )
    # Reuse the original bodies without importing GPU-dependent modules.
    code = "from __future__ import annotations\n" + "\n".join(map(ast.unparse, subset))
    # Execute only the enumerated definitions from the two local Git objects.
    exec(compile(code, file, "exec"), ctx)  # noqa: S102
    return ctx.get(owner)


metrics = Mock()
module = dict(
    ucmmetrics=metrics,
    logger=Mock(),
    RequestStatus=NS(PREEMPTED="PREEMPTED"),
    KVConnectorWorkerMetadata=object,
)
uc = "ucm/integration/vllm/ucm_connector.py"
Direct = load_methods(
    UCM,
    U_REF,
    uc,
    "UCMDirectConnector",
    {
        "_get_full_hit_recompute_tokens",
        "get_num_new_matched_tokens",
        "update_state_after_alloc",
        "_generate_dispatch_meta",
        "get_block_size",
        "update_connector_output",
        "_track_async_dump_requests",
        "request_finished",
        "get_finished",
        "_poll_pending_load_tasks",
        "_record_load_error",
        "get_block_ids_with_load_errors",
    },
    module,
    ("RequestMeta", "RequestDispatchMeta", "UCMWorkerMetadata"),
)
Adapter = load_methods(
    UCM, U_REF, uc, "UCMConnector", {"_record_prefix_cache_token_metrics"}, module
)
vm = dict(
    FullAttentionSpec=NS, ChunkedLocalAttentionSpec=NS, cdiv=lambda x, y: -(-x // y)
)
load_methods(
    VLLM, V_REF, "vllm/v1/core/kv_cache_utils.py", "", {"resolve_block_hashes"}, vm
)
Manager = load_methods(
    VLLM,
    V_REF,
    "vllm/v1/core/single_type_kv_cache_manager.py",
    "FullAttentionManager",
    {"find_longest_cache_hit"},
    vm,
)
Request = load_methods(
    VLLM, V_REF, "vllm/v1/request.py", "Request", {"get_max_cache_hit_length"}, vm
)
Scheduler = load_methods(
    VLLM,
    V_REF,
    "vllm/v1/core/sched/scheduler.py",
    "Scheduler",
    {"_update_requests_with_invalid_blocks"},
    vm,
)
prefix = 131072


def read(n, size, hbm, mode, available=prefix):
    req = Request()
    req.num_tokens = n
    req.all_token_ids = range(n)
    req.request_id = "R7"
    req.prefix_cache_hit_limit = None
    req.status = "WAITING"
    # A unique ordinal stands for each complete block in a shared, otherwise identical prefix.
    hashes = list(range(n // size))
    pool = NS(
        hash_block_size=size,
        get_cached_block=lambda i, groups: [i + 1] if i < hbm // size else None,
    )
    _, local = Manager.find_longest_cache_hit(
        hashes,
        req.get_max_cache_hit_length(),
        [0],
        pool,
        NS(block_size=size),
        False,
        size,
    )
    base = dict(
        n=n,
        size=size,
        resident=hbm,
        mode=mode,
        local=local,
        raw=0,
        credit=0,
        blocks=0,
        async_load=False,
    )
    if mode == "apc":
        return base
    d = Direct()
    vars(d).update(
        block_size=size,
        cp_world_size=1,
        _pending_async_load_dispatches={},
        _async_load_req_ids=set(),
        requests_meta={},
        request_block_hasher=lambda r: hashes,
        enable_record_traces=False,
        persist_token_threshold=0,
        use_layerwise=mode == "layer",
        _vllm_config=NS(speculative_config=None),
        _prefetch_direct_hit_key_hotness=Mock(),
        _lookup_all_stages=lambda keys: sum(i < available // size for i in keys) - 1,
    )
    credit, dispatch = d.get_num_new_matched_tokens(req, local)
    adapter = Adapter()
    adapter.get_block_size = lambda: size
    adapter._record_prefix_cache_token_metrics(req, local, credit)
    assert metrics.update_stats.call_args.args[0]["ucm_hit_tokens_total"] == credit
    pages = list(range(math.ceil(n / size)))
    d.update_state_after_alloc(req, NS(get_block_ids=lambda: (pages,)), credit)
    selected = []
    raw = 0
    if req.request_id in d.requests_meta:
        meta = d.requests_meta[req.request_id]
        raw = (meta.total_hit_block_num - meta.hbm_hit_block_num) * size
        if dispatch:
            selected = d._pending_async_load_dispatches[req.request_id].load_block_ids[
                1
            ]
        elif mode == "layer":
            selected = d._generate_dispatch_meta(
                meta, n - local - credit, pages
            ).load_block_ids[1]
    return dict(base, raw=raw, credit=credit, blocks=len(selected), async_load=dispatch)


def resolve(datum, outcome, bytes_per_position=131072):
    local, size, count = datum["local"], datum["size"], datum["blocks"]
    selected = list(range(local // size, local // size + count))
    d = Direct()
    vars(d).update(
        _invalid_block_ids=set(),
        _pending_load_tasks={
            "R7": NS(task=1, submitted_at=0, event_handle=0, vllm_block_ids=selected)
        },
        block_data_size=size * bytes_per_position,
        _connector_worker_meta=Mock(),
    )
    d._poll_load_task = Mock(return_value=outcome != "pending")
    if outcome == "error":
        d._poll_load_task.side_effect = OSError("injected failure")
    metrics.reset_mock()
    done = d._poll_pending_load_tasks()
    invalid = d.get_block_ids_with_load_errors()
    logged = sum(
        call.args[0].get("load_bytes_total", 0)
        for call in metrics.update_stats.call_args_list
    )
    req = NS(request_id="R7", num_computed_tokens=local + datum["credit"])
    scheduler = Scheduler()
    scheduler.block_size = size
    scheduler.kv_cache_manager = NS(
        get_block_ids=lambda _: (list(range(local // size + count)),)
    )
    _, undo, _ = scheduler._update_requests_with_invalid_blocks(
        [req], invalid, {}, evict_blocks=False
    )
    return dict(
        finished="R7" in done,
        invalid=len(invalid),
        success_bytes=logged,
        cursor=req.num_computed_tokens,
        undo=undo,
    )


cases = [
    read(prefix + offset, b, h, mode)
    for offset in (-1, 0, 1, 2, 2048)
    for b in (16, 64, 128)
    for h in (0, 65536, prefix)
    for mode in ("apc", "direct", "layer")
]
probe = read(prefix + 1, 128, 65536, "direct")
events = {status: resolve(probe, status) for status in ("pending", "ok", "error")}
assert events["error"] == dict(
    finished=True, invalid=512, success_bytes=0, cursor=65536, undo=65536
)
assert events["ok"]["success_bytes"] == 8 * 2**30
for record in cases:
    assert 0 <= record["credit"] <= record["raw"]
    assert record["local"] + record["credit"] < record["n"]
    assert record["blocks"] * record["size"] == record["raw"]
print(len(cases), "boundary cases")
print("Worker completion states:", list(events))
r17 = {mode: read(514, 128, 128, mode, 384) for mode in ("apc", "direct", "layer")}
r17_events = {outcome: resolve(r17["direct"], outcome, 65536) for outcome in events}
assert r17_events["error"]["cursor"] == 128 and r17_events["ok"]["cursor"] == 384
assert r17_events["ok"]["success_bytes"] == 16777216


def r17_lifecycle(fail):
    """Direct, CP 1, one worker. Keep the assigned page order from the case."""
    d = Direct()
    req = NS(
        request_id="R17", num_tokens=514, all_token_ids=range(1, 515), status="WAITING"
    )
    vars(d).update(
        block_size=128,
        cp_world_size=1,
        requests_meta={},
        _pending_async_load_dispatches={},
        _async_load_req_ids=set(),
        _async_dump_req_ids=set(),
        _pending_dump_tasks=[],
        _pending_load_tasks={},
        _invalid_block_ids=set(),
        use_layerwise=False,
        enable_record_traces=False,
        persist_token_threshold=0,
        _vllm_config=NS(speculative_config=None),
        _rank_consistency=Mock(),
        _connector_worker_meta=module["UCMWorkerMetadata"](),
        request_block_hasher=lambda r: list(range(len(r.all_token_ids) // 128)),
        _prefetch_direct_hit_key_hotness=Mock(),
        _lookup_all_stages=lambda keys: 1,
        block_data_size=8 * 2**20,
    )
    credit, load_async = d.get_num_new_matched_tokens(req, 128)
    assert load_async and credit == 256
    d.update_state_after_alloc(req, NS(get_block_ids=lambda: ([3, 7, 2],)), credit)
    logical, pages = d._pending_async_load_dispatches["R17"].load_block_ids
    assert logical == [1, 2] and pages == [7, 2]
    d._pending_load_tasks["R17"] = NS(
        task=1, submitted_at=0, event_handle=0, vllm_block_ids=pages
    )
    d._poll_load_task = Mock(return_value=True)
    if fail:
        d._poll_load_task.side_effect = OSError("injected failure")
    finished = d._poll_pending_load_tasks()
    invalid = sorted(d.get_block_ids_with_load_errors())
    d.update_connector_output(NS(kv_connector_worker_meta=d._connector_worker_meta))
    # Missing-block feedback has a separate repair path. This fault is a
    # generic I/O exception with no missing_reqs hint.
    assert ("R17" in d.requests_meta) == (not fail)
    dump = []
    if not fail:
        for step, (n, ids) in enumerate(
            [(64, [3, 7, 2, 6]), (64, []), (2, [11]), (1, []), (1, []), (1, [])]
        ):
            meta = d._generate_dispatch_meta(
                d.requests_meta["R17"], n, ids, need_load=False
            )
            d._track_async_dump_requests({"R17": meta})
            assert not meta.load_block_ids[0]
            if meta.dump_block_ids[0]:
                dump.append([step, *meta.dump_block_ids])
        assert dump == [[1, [3], [6]]]
    defer, _ = d.request_finished(req, [3, 7, 2, 6, 11])
    # Scheduler and worker own independent pending sets.
    worker = Direct()
    worker._async_dump_req_ids = {"R17"} if dump else set()
    worker._pending_dump_tasks = [NS(request_ids={"R17"})] if dump else []
    worker._pending_load_tasks = {}
    worker._rank_consistency = Mock()
    worker._wait_pending_dump_task = Mock()
    sending, _ = worker.get_finished({"R17"})
    assert (
        defer
        == bool(sending)
        == bool(worker._wait_pending_dump_task.called)
        == (not fail)
    )
    return dict(
        load=[logical, pages],
        finished=sorted(finished),
        invalid=invalid,
        dump=dump,
        defer=defer,
        finished_sending=sorted(sending or []),
    )


lifetime = {"success": r17_lifecycle(False), "io_error": r17_lifecycle(True)}
print("R17 Direct lifecycle", lifetime)
(ROOT / "boundary.json").write_text(
    json.dumps(
        dict(
            cases=cases,
            events=events,
            r17=r17,
            r17_events=r17_events,
            r17_lifecycle=lifetime,
        ),
        indent=2,
    )
    + "\n"
)

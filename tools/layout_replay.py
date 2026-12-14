"""Run only against trusted Git objects. Extract layout logic without importing vLLM accelerator plugins."""

import ast
import json
import math
import os
import subprocess
import sys
import tempfile
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest.mock import Mock

import numpy as np
import torch
from revisions import UCM_REF as U
from revisions import VLLM_REF as V

ucm, vllm = sys.argv[1:3]
torch.set_num_threads(1)
out = Path(sys.argv[3])


def methods(repo, commit, path, names, **context):
    src = subprocess.check_output(
        ["git", "-C", repo, "show", commit + ":" + path], text=True
    )
    subset = [
        node for node in ast.parse(src).body if getattr(node, "name", "") in names
    ]
    assert len(subset) == len(names)
    code = "from __future__ import annotations\n" + "\n".join(
        ast.unparse(n) for n in subset
    )
    # Only named definitions from the pinned local Git object are evaluated.
    context["__name__"] = __name__
    exec(compile(code, path, "exec"), context)  # noqa: S102
    return Obj(**{name: context[name] for name in names})


logger = Mock()


def extract_layer_index(name):
    return int(name.split(".")[1])


kv = methods(
    ucm,
    U,
    "ucm/integration/vllm/ucm_connector.py",
    ["KVCacheTensorInfo", "KVCacheLayout", "_get_store_io_sizes"],
    logger=logger,
    extract_layer_index=extract_layer_index,
    torch=torch,
    np=np,
    math=math,
    dataclass=dataclass,
    defaultdict=defaultdict,
)


def layout(tensors, by_layer, pages):
    vcfg = Obj(
        parallel_config=Obj(pipeline_parallel_size=1, decode_context_parallel_size=1),
        model_config=Obj(hf_text_config=Obj(num_hidden_layers=len(tensors))),
    )
    return kv.KVCacheLayout(
        tensors, {"use_layerwise": by_layer}, vcfg, Obj(num_blocks=pages)
    )


def replay(order, kind, layerwise, heads=8, pages=8):
    shape = (128, heads, 128) if order == "NHD" else (heads, 128, 128)

    # Same storage size, different tensor descriptors and actual strides.
    def alloc():
        if kind == "kv-first":
            return torch.zeros(2, pages, *shape, dtype=torch.bfloat16)
        pair = torch.zeros(pages, 2, *shape, dtype=torch.bfloat16)
        return pair if kind == "fused" else (pair[:, 0], pair[:, 1])

    tensors = {f"layers.{i}": alloc() for i in range(32)}
    obj = layout(tensors, layerwise, pages)
    idx = (5, 3, 64) if order == "NHD" else (3, 5, 64)
    t = tensors["layers.16"]
    item = t[(7, 1, *idx)] if kind == "fused" else t[1][(7, *idx)]
    item.fill_(1.5)
    row = obj.extract_block_addrs([7], layer_first=layerwise)
    sizes = obj.tensor_size_list
    copy_index = (0 if layerwise else 16) * (1 if kind == "fused" else 2) + (
        0 if kind == "fused" else 1
    )
    addrs = row[16, 0] if layerwise else row[0]
    within = item.data_ptr() - int(addrs[copy_index])
    assert 0 <= within < sizes[copy_index]
    shard, block = kv._get_store_io_sizes(int(obj.shard_size), int(obj.block_size))
    offset = (16 if layerwise else 0) * shard + sum(sizes[:copy_index]) + within
    if heads == 8:
        assert offset == (8661888 if order == "NHD" else 8750464)
    else:
        assert offset == (4331392 if order == "NHD" else 4425088)
    assert block == heads * 2 * 1024 * 1024
    # Walk only tensors we own. Match every UCM descriptor against the real
    # CPU page pointer, gather into a temporary file, then read back each shard.
    by_address = {}
    for tensor in tensors.values():
        views = (tensor[7],) if kind == "fused" else (tensor[0][7], tensor[1][7])
        for page in views:
            by_address[page.data_ptr()] = page
    with tempfile.TemporaryFile() as fp:
        for i, addr in enumerate(row.reshape(-1, len(sizes))):
            payload = bytearray()
            for ptr, count in zip(addr, sizes):
                page = by_address[int(ptr)]
                assert page.is_contiguous() and page.nbytes == count
                payload.extend(page.view(torch.uint8).numpy().tobytes())
            payload.extend(bytes(shard - len(payload)))
            assert os.pwrite(fp.fileno(), payload, i * shard) == shard
        assert os.fstat(fp.fileno()).st_size == block
        data = b"".join(
            os.pread(fp.fileno(), shard, i * shard) for i in range(block // shard)
        )
        assert len(data) == block
        assert data[offset : offset + 2] == bytes.fromhex("c03f")
        assert data.count(bytes.fromhex("c03f")) == 1
        if "--samples" in sys.argv and kind == "kv-first" and not layerwise:
            name = ("R17-" if heads == 4 else "") + order + ".bin"
            (out / name).write_bytes(data)
    return dict(
        order=order,
        kind=kind,
        strategy="Layerwise" if layerwise else "Direct",
        shape=list(row.shape),
        preads=block // shard,
        first_stride=int(obj.block_stride_lists.flat[0]),
        segments=len(sizes),
        segment_bytes=sizes[0],
        shard_bytes=shard,
        block_bytes=block,
        offset=offset,
        element_hex=data[offset : offset + 2].hex(),
    )


@dataclass(frozen=True)
class Spec:
    flavor: str

    @staticmethod
    def merge(parts):
        if len(set(parts)) != 1:
            raise ValueError("different spec buckets")
        return parts[0]


def cdiv(a, b):
    return (a + b - 1) // b


def create_kv_cache_group_specs(specs, groups):
    # Capture exact layer membership before construction of vLLM objects.
    return groups


planning = methods(
    vllm,
    V,
    "vllm/v1/core/kv_cache_planning.py",
    ["_get_kv_cache_groups_uniform_page_size"],
    logger=logger,
    cdiv=cdiv,
    create_kv_cache_group_specs=create_kv_cache_group_specs,
    defaultdict=defaultdict,
    math=math,
)
cases = [
    replay(order, kind, lw)
    for order in ("NHD", "HND")
    for kind in ("kv-first", "split-view", "fused")
    for lw in (False, True)
]
groups = []
for fa, sw in ((2, 3), (2, 4), (3, 4), (4, 6), (4, 5), (8, 12), (10, 30)):
    specs = {
        name + str(i): Spec(name)
        for name, n in [("F", fa), ("W", sw)]
        for i in range(n)
    }
    ids = planning._get_kv_cache_groups_uniform_page_size(specs)
    groups.append(dict(fa=fa, sw=sw, groups=ids))
assert groups[0]["groups"] == [["F0", "F1"], ["W0", "W2"], ["W1"]]
assert [len(g["groups"]) for g in groups[:5]] == [3, 3, 2, 3, 2]
# A synthetic non-4KiB-aligned layer with 16 × (512+64) BF16 elements.
assert kv._get_store_io_sizes(18432, 32 * 18432) == (20480, 655360)
assert kv._get_store_io_sizes(32 * 18432, 32 * 18432) == (589824, 589824)
report = dict(
    ucm=U,
    vllm=V,
    torch=torch.__version__,
    byteorder=sys.byteorder,
    cases=cases,
    groups=groups,
    r17=[
        replay(order, "kv-first", layerwise, heads=4, pages=32)
        for order in ("NHD", "HND")
        for layerwise in (False, True)
    ],
)
(out / "anatomy.json").write_text(json.dumps(report, indent=2) + "\n")
print(
    "CPU checks passed:",
    len(cases) + len(report["r17"]),
    "layout cases,",
    len(groups),
    "bucket cases + 2 alignment checks.",
)
print(cases[0], cases[-1], groups[0])

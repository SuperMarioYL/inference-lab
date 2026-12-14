"""Run the pinned HLA / FAWA restore branches with synthetic state occupancy."""

import ast
import hashlib
import json
import pickle
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace as NS

from revisions import UCM_REF as ref

ucm, _, target = sys.argv[1:4]


def isolate(file, class_name, methods, **context):
    path = "ucm/integration/vllm/" + file + ".py"
    text = subprocess.check_output(
        ["git", "-C", ucm, "show", ref + ":" + path], text=True
    )
    cls = next(
        node
        for node in ast.parse(text).body
        if isinstance(node, ast.ClassDef) and node.name == class_name
    )
    members = [
        node
        for node in cls.body
        if isinstance(node, ast.FunctionDef) and node.name in methods
    ]
    assert len(members) == len(methods)
    code = "from __future__ import annotations\n" + "\n".join(
        ast.unparse(node) for node in members
    )
    # The method body may refer to its own class via a static method.
    exec(compile(code, path, "exec"), context)  # noqa: S102
    cls = type(class_name, (), {name: context[name] for name in methods})
    context[class_name] = cls
    return cls


HLA = isolate(
    "hla_connector",
    "KVCacheGroupManager",
    ["lookup_full_attention_group", "lookup_external_hit_tokens"],
)
FAWA = isolate("hma_connector", "UCMFAWAConnector", ["_lookup_external_hit_blocks"])
hla = HLA()
hla.full_attn_groups = [NS(group_id=0, block_size=128)]
hla.num_groups = 3
hla.lcm_block_size = 256
hla.state_groups = [0, 1]
hla.compute_mamba_align_state_hash = lambda group, pos, ids: (group, pos // 128 - 1)
fawa = FAWA()
fawa.fa_store = "fa"
fawa.wa_store = "wa"
fawa.window_group_ids = [1]


def cutoff(missing, absent0, absent1):
    keys = list(range(8))

    def prefix(ks):
        return next((i - 1 for i, key in enumerate(ks) if key == missing), len(ks) - 1)

    def reverse(_, ks):
        return max((key for key in ks if key != absent0), default=-1)

    def lookup_all(states):
        return [(absent0, absent1)[group] != pos for group, pos in states]

    fawa._rank_consistency = NS(
        lookup_on_prefix=lambda _, ks: prefix(ks), lookup_on_reverse=reverse
    )
    fa = fawa._lookup_external_hit_blocks(keys)
    h = hla.lookup_external_hit_tokens(0, [keys, [], []], prefix, lookup_all)[0]
    return dict(missing=missing, absent0=absent0, absent1=absent1, hla=h, fawa=fa * 128)


def _generate_extra_keys(*args):
    return None, 0


def _validate_request_hash_semantics(request):
    # Only plain token IDs are supplied to this fixture.
    assert set(vars(request)) == {"all_token_ids"}


Hasher = isolate(
    "request_hasher",
    "RequestHasher",
    ["__init__", "__call__", "make_request_block_hasher"],
    hashlib=hashlib,
    pickle=pickle,
    _generate_extra_keys=_generate_extra_keys,
    _validate_request_hash_semantics=_validate_request_hash_semantics,
)
chains = []
for mode in ("direct", "layerwise"):
    for rank in (0, 1):
        # This sample namespace is intentionally not a deployment cache key.
        meta = f"inference-lab:{mode}:tp=2:rank={rank}"
        hasher = Hasher(meta).make_request_block_hasher(4)
        for edit in (-1, 5, 9, 16):
            ids = [i + 1 + (100 if i == edit else 0) for i in range(18)]
            hashes = hasher(NS(all_token_ids=ids))
            chains.append(
                dict(mode=mode, rank=rank, edit=edit, keys=[k.hex() for k in hashes])
            )

cases = [
    cutoff(a, b, c) for a in range(-1, 8) for b in (-1, 3, 5, 7) for c in (-1, 3, 5, 7)
]
assert cutoff(-1, 7, 5)["hla"] == 512 and cutoff(-1, 7, 5)["fawa"] == 896
assert len(chains[0]["keys"]) == 4
assert (
    chains[0]["keys"][0] == chains[1]["keys"][0]
    and chains[0]["keys"][1] != chains[1]["keys"][1]
)
RankKeys = isolate("ucm_connector", "UCMDirectConnector", ["_rank_store_block_ids"])
r17_keys = []
for mode in ("direct", "layerwise"):
    request_hasher = Hasher(f"inference-lab:{mode}:tp=2:rank=0")
    create = request_hasher.make_request_block_hasher(128)
    for index in (-1, 5, 133, 261, 389, 512):
        ids = [pos + 1 + (100 if pos == index else 0) for pos in range(514)]
        logical = create(NS(all_token_ids=ids))
        rank_keys = []
        for rank in (0, 1):
            worker = RankKeys()
            worker.is_mla = False
            worker.tp_size = 2
            worker.tp_rank = rank
            worker.request_hasher = Hasher(f"inference-lab:{mode}:tp=2:rank={rank}")
            rank_keys.append(
                [key.hex() for key in worker._rank_store_block_ids(logical)]
            )
        assert rank_keys[0] == [key.hex() for key in logical]
        assert len(logical) == 4 and all(a != b for a, b in zip(*rank_keys))
        r17_keys.append(dict(mode=mode, edit=index, keys=rank_keys))
(Path(target) / "hybrid.json").write_text(
    json.dumps(dict(cases=cases, chains=chains, r17=r17_keys), indent=2) + "\n"
)
print("Hybrid replay:", len(cases), "restore cases and", len(chains), "key sequences")

# The Lite connector predicts memory-pool width from config only when
# authoritative allocation descriptors are missing. Verify both paths.
current_platform = NS(device_type="cuda")
UCMHLALiteConnector = isolate(
    "hla_connector",
    "UCMHLALiteConnector",
    ["is_glm53_flash_architecture", "_compute_hla_block_data_size"],
    current_platform=current_platform,
)
size_of = UCMHLALiteConnector._compute_hla_block_data_size
models = subprocess.check_output(
    ["git", "-C", ucm, "show", ref + ":docs/docs-site/docs/assets/model-configs.js"],
    text=True,
)


def model(name):
    raw = models.split(json.dumps(name) + ":", 1)[1].lstrip()
    return json.JSONDecoder().raw_decode(raw)[0]


capacity = {
    "configs": {
        "glm": model("zai-org/GLM-5.3-Flash"),
        "qwen": model("Qwen/Qwen3.8-27B"),
    },
    "rows": [],
}
for key, cfg in capacity["configs"].items():
    for device in ["cuda", "npu"]:
        current_platform.device_type = device
        for tp in (1, 2, 4, 8):
            for spec in (0, 1, 3):
                for state in ("float32", "bfloat16"):
                    hf = NS(**{**cfg, "mamba_ssm_dtype": state})
                    architectures = (
                        ["Glm5NextForConditionalGeneration"] if key == "glm" else []
                    )
                    vcfg = NS(
                        model_config=NS(
                            dtype=cfg["dtype"],
                            hf_config=NS(architectures=architectures),
                            hf_text_config=hf,
                        ),
                        parallel_config=NS(tensor_parallel_size=tp),
                        speculative_config=NS(num_speculative_tokens=spec)
                        if spec
                        else None,
                    )
                    size = size_of(
                        vcfg, NS(kv_cache_groups=[]), bool(cfg.get("is_mla"))
                    )
                    capacity["rows"].append(
                        dict(
                            key=key,
                            device=device,
                            tp=tp,
                            spec=spec,
                            state=state,
                            size=size,
                        )
                    )
capacity["planned"] = []
for stride in (0, 4096):
    tensors = [NS(size=n * 1024**2, layer_stride=stride) for n in (32, 16)]
    size = size_of(None, NS(num_blocks=8, kv_cache_tensors=tensors), True)
    assert size == (6 if stride == 0 else 4) * 1024**2
    capacity["planned"].append(size)
(Path(target) / "capacity.json").write_text(json.dumps(capacity, indent=2) + "\n")
print(
    "UCM HLA Lite capacity:",
    len(capacity["rows"]),
    "model variants and 2 descriptor cases",
)

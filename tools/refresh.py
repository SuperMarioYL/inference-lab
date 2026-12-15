"""Reproduce the checked-in evidence with the two trusted local Git checkouts.

python3 -B tools/refresh.py <ucm-repo> <vllm-repo> [--update]
No vLLM imports, accelerator, model weights or active store required.
"""

import argparse
import ast
import json
import os
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

from revisions import UCM_REF as UCM
from revisions import VLLM_REF as VLLM

HERE = Path(__file__).resolve().parent
LAB = HERE.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("ucm", type=Path)
parser.add_argument("vllm", type=Path)
parser.add_argument("--update", action="store_true")
parser.add_argument(
    "--samples",
    action="store_true",
    help="Verify four CPU raw samples through the built UI and save a ZIP",
)
parser.add_argument(
    "--sources-only",
    action="store_true",
    help="Check source anchors and offline excerpt ranges without executing CPU replays",
)
args = parser.parse_args()


def source(rel):
    vllm = rel.startswith("vllm/")
    commit, repo = (VLLM, args.vllm) if vllm else (UCM, args.ucm)
    return subprocess.check_output(["git", "-C", repo, "show", commit + ":" + rel])


def probe_cpp(tmp):
    codec = "ucm/store/compress/cc/compress_lib/"
    for path in [
        "ucm/store/posix/cc/block_tracker.h",
        "ucm/store/detail/type/types.h",
    ] + [
        codec + f
        for f in ("tunstall.h", "tunstall.cc", "tunstall_bf16.h", "tunstall_bf16.cc")
    ]:
        file = tmp / (
            "type/types.h" if path.endswith("type/types.h") else Path(path).name
        )
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(source(path))
    exe = tmp / "native_probe"
    subprocess.run(
        [
            os.environ.get("CXX", "c++"),
            "-std=c++20",
            "-O2",
            "-I",
            tmp,
            HERE / "native_probe.cc",
            tmp / "tunstall.cc",
            tmp / "tunstall_bf16.cc",
            "-o",
            exe,
        ],
        check=True,
    )
    result = json.loads(subprocess.check_output([exe]))
    (tmp / "native.json").write_text(json.dumps(result, indent=2) + "\n")
    print(
        "C++ commit bitmaps:",
        result["tracker"],
        "codec:",
        [c["encoding"] for c in result["codec"]],
    )


def check_v41(tmp):
    # The repository fixture builds local byte buffers and exercises the
    # adapter's physical value/scale slicing. It needs no accelerator runtime.
    case = "test/suites/Unit/test_ucm_v41_compat.py"
    for path in [
        case,
        "ucm/integration/vllm/hma_connector.py",
        "ucm/integration/vllm/ucm_connector.py",
        "ucm/integration/vllm/request_hasher.py",
    ]:
        dst = tmp / path
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(source(path))
    methods = [
        "test_ascend_v41_page_metadata_survives_scheduler_spec_flattening",
        "test_ascend_v41_rounds_window_snapshots_to_complete_pages",
        "test_ascend_v41_bounded_replay_persists_fa_pages_only",
        "test_spec_formats_select_packed_value_scale_descriptors",
        "test_packed_v41_page_roundtrip_preserves_values_and_scales",
    ]
    subprocess.run(
        [
            sys.executable,
            "-B",
            "-m",
            "unittest",
            *("test_ucm_v41_compat.UCMV41CompatibilityTest." + fn for fn in methods),
        ],
        cwd=(tmp / case).parent,
        check=True,
    )


def verify_sources():
    references = json.loads((LAB / "src/atlas/topics.json").read_text())["sources"]
    clips = json.loads((LAB / "src/debug/excerpts.json").read_text())["snippets"]
    cache = {}
    trees = {}
    ranges = [(path, line, line, symbol) for path, line, symbol in references.values()]
    for clip in clips.values():
        path, start, end = clip["path"], clip["first"], clip["last"]
        if path not in cache:
            cache[path] = source(path).splitlines()
        lines = [line.decode() for line in cache[path][start - 1 : end]]
        assert lines == clip["lines"], (path, start, end)
        ranges.append((path, start, end, clip["symbol"]))

    for path, line, last, symbol in ranges:
        if path not in cache:
            cache[path] = source(path).splitlines()
        contents = cache[path]
        assert 0 < line <= len(contents), (path, line)
        if path.endswith(".py"):
            if path not in trees:
                trees[path] = ast.parse(b"\n".join(contents))
            tree = trees[path]
            names = [
                node.name
                for node in ast.walk(tree)
                if isinstance(
                    node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
                )
                and node.lineno <= line <= last <= node.end_lineno
            ]
            assert symbol == ".".join(names), (path, line, symbol, names)
        elif path.endswith(".js"):
            functions = [s for s in contents[:line] if s.startswith(b"function ")]
            assert functions[-1].startswith(b"function " + symbol.encode() + b"("), (
                path,
                line,
                symbol,
            )
        else:
            assert symbol.encode() in b"\n".join(
                contents[max(0, line - 60) : line + 1]
            ), (path, line, symbol)
    print(len(references), "anchors and", len(clips), "excerpts in", len(cache), "files checked.")


def main():
    if args.sources_only:
        verify_sources()
        return
    with tempfile.TemporaryDirectory() as temp:
        tmp = Path(temp)
        for replay in ("layout_replay.py", "boundary_replay.py", "group_replay.py"):
            subprocess.run(
                [sys.executable, "-B", HERE / replay, args.ucm, args.vllm, tmp]
                + (
                    ["--samples"]
                    if args.samples and replay == "layout_replay.py"
                    else []
                ),
                check=True,
            )
        probe_cpp(tmp)
        check_v41(tmp)
        verify_sources()
        for name in ("anatomy", "boundary", "native", "hybrid", "capacity"):
            dest = (
                LAB
                / ("tests/fixtures" if name == "anatomy" else "src/atlas/evidence")
                / (name + ".json")
            )
            payload = (tmp / dest.name).read_text()
            if args.update:
                dest.write_text(payload)
            else:
                expected, current = json.loads(dest.read_text()), json.loads(payload)
                # A different installed torch version is not a layout mismatch.
                if name == "anatomy":
                    expected.pop("torch", None)
                    current.pop("torch", None)
                assert current == expected, f"Replay differs from {dest}"
        if args.samples:
            subprocess.run(
                ["node", HERE / "check-samples.mjs", tmp], cwd=LAB, check=True
            )
            bundle = LAB / "evidence" / "kv-samples.zip"
            bundle.parent.mkdir(exist_ok=True)
            with zipfile.ZipFile(
                bundle, "w", compression=zipfile.ZIP_DEFLATED
            ) as archive:
                for order in ("NHD", "HND", "R17-NHD", "R17-HND"):
                    for ext in ("bin", "json"):
                        filename = f"{order}.{ext}"
                        archive.write(tmp / filename, filename)
                archive.write(HERE / "SAMPLES.md", "README.md")
            print("Samples:", bundle)
        print("Evidence updated." if args.update else "All fixture comparisons passed.")


if __name__ == "__main__":
    main()

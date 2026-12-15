"""Package this directory only, excluding dependencies, temporary files and unrelated examples."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
names = [
    ".gitignore",
    "README.md",
    "SOURCE_INDEX.md",
    "TEST_REPORT.md",
    "index.html",
    "assets/server.blend",
    "assets/server.glb",
    "evidence/tours.json",
    "evidence/walks.json",
    "evidence/walk-performance.json",
    "inline.mjs",
    "package.json",
    "pnpm-lock.yaml",
    "tsconfig.json",
    "vite.config.ts",
    "playwright.config.ts",
    "dist/inference-lab.html",
    "evidence/performance.json",
    "evidence/kv-samples.zip",
]
for directory in ("src", "tests", "tools"):
    for file in sorted((ROOT / directory).rglob("*")):
        if file.is_file() and file.suffix in {
            ".ts",
            ".tsx",
            ".json",
            ".css",
            ".py",
            ".mjs",
            ".md",
            ".cc",
        }:
            names.append(file.relative_to(ROOT).as_posix())

# Include only reviewed browser screenshots, never arbitrary files from evidence.
shots = [
    "debug-4096",
    "debug-request",
    "debug-slot",
    "debug-matrix",
    "debug-reader",
    "debug-release",
    "debug-phone",
    "four-home",
    "four-wait",
    "four-hardware",
    "four-slot",
    "four-groups",
    "four-reader",
    "four-phone",
    "four-narrow",
    "scene",
    "exploded",
    "scene-light",
    "ingress",
    "lookup",
    "dispatch",
    "valid",
    "prefill-1",
    "prefill-2",
    "prefill-3",
    "annotated-prefill",
    "follow-copy",
    "follow-layer",
    "follow-output",
    "draft-verification",
    "save",
    "tp",
    "logits",
    "decode",
    "last-output",
    "retained-pages",
    "drain",
    "token-134",
    "invalid",
    "r17-keys",
    "phone-decode",
    "chip",
    "pool",
    "transfer",
    "lineage",
    "tensor",
    "bits",
    "attention",
    "hex",
    "release",
    "handoff",
    "shared",
    "divergence",
    "group-comparison",
    "layerwise",
    "forward",
    "phone",
    "phone-wait",
    "phone-tensor",
    "landscape",
]
names += ["evidence/" + shot + ".png" for shot in shots]
dest = ROOT / "dist/inference-lab.zip"
for item in names:
    if not (ROOT / item).is_file():
        raise FileNotFoundError(item)
with ZipFile(dest, "w", compression=ZIP_DEFLATED) as archive:
    for name in names:
        target = "inference-lab/" + name
        if name.endswith(".md"):
            # Documents in a downloaded bundle must keep working without DNS.
            text = (ROOT / name).read_text()
            text = text.replace(
                "](https://inference-lab.lei6393.com/",
                "](dist/inference-lab.html",
            )
            archive.writestr(target, text)
        else:
            archive.write(ROOT / name, target)
with ZipFile(dest) as bundle:
    assert bundle.testzip() is None
    assert len(bundle.namelist()) == len(names)
print(f"{len(names)} files. ZIP verified at {dest}")

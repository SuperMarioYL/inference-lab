"""Shared pins for the browser source links and local, trusted CPU replays."""

import json
from pathlib import Path

pins = json.loads(
    (Path(__file__).resolve().parents[1] / "src/atlas/revisions.json").read_text()
)
UCM_REF = pins["ucm"]["version"]
VLLM_REF = pins["vllm"]["version"]

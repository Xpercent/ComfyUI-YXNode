"""Run offline checks by default. Integration is always explicit."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from urllib.request import Request, urlopen

from check_docs import check_docs

ROOT = Path(__file__).resolve().parents[1]
TARGETS = ("all", "nodes", "model", "lora", "repair", "python", "js", "docs", "integration")


def execute(*args):
    result = subprocess.run(args, cwd=ROOT)
    if result.returncode:
        raise SystemExit(result.returncode)


def python_tests(prefix):
    python = Path(sys.executable)
    if sys.prefix == sys.base_prefix:
        local = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        if local.is_file():
            python = local
    pattern = f"test_{prefix}*.py"
    if not any((ROOT / "tests/python").glob(pattern)):
        raise SystemExit(f"Missing Python tests: {pattern}")
    execute(python, "-m", "unittest", "discover", "-s", "tests/python", "-p", pattern)


def js_tests(prefix):
    node = shutil.which("node")
    if not node:
        raise SystemExit("Node.js >=22 required")
    files = sorted((ROOT / "tests/js").glob(f"{prefix}*.test.js"))
    if not files:
        raise SystemExit(f"Missing JS tests: {prefix}*.test.js")
    # Run node:test directly so a timeout also stops leaked timers in the test process.
    for file in files:
        try:
            subprocess.run([node, file], cwd=ROOT, check=True, timeout=10)
        except subprocess.TimeoutExpired:
            raise SystemExit(f"{file.name} timed out after 10s. Check timers and open handles.") from None
        except subprocess.CalledProcessError as error:
            raise SystemExit(error.returncode) from None


def integration():
    base = os.getenv("COMFYUI_URL", "http://127.0.0.1:8188").rstrip("/")
    for name, outputs in {
        "UNetCheckpointMixedLoader": ["MODEL", "CLIP", "VAE"],
        "CLIPTextEncodePositiveNegative": ["CONDITIONING", "CONDITIONING"],
        "LoadSaveImage": ["IMAGE", "STRING"],
        "JoinStringMultiple": ["STRING"],
        "StringRegexExtract": ["STRING"],
        "StringMarkdownNote": [],
    }.items():
        with urlopen(f"{base}/object_info/{name}", timeout=10) as response:
            info = json.load(response).get(name, {})
        if info.get("output") != outputs or info.get("category") != "YXNode":
            raise SystemExit(f"Missing or incompatible node: {name}")
    scan = Request(f"{base}/yxnode/models/scan", data=b'{"items":[]}', headers={"Content-Type": "application/json"})
    with urlopen(scan, timeout=10) as response:
        if not isinstance(json.load(response).get("directories"), dict):
            raise SystemExit("Unexpected model scan response")
    print("ComfyUI node metadata and model scan OK")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", nargs="?", default="all", choices=TARGETS)
    target = parser.parse_args().target
    if target == "integration":
        integration()
        return
    if target in ("all", "docs"):
        check_docs(ROOT)
    if target in ("all", "python", "nodes", "model"):
        python_tests(target if target in ("nodes", "model") else "")
    if target not in ("docs", "python"):
        js_tests("" if target in ("all", "js") else target)


if __name__ == "__main__":
    main()

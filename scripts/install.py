"""Install only runtime files; never replace the user's entire plugin folder."""

from pathlib import Path
from shutil import copy2
import sys

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ("__init__.py", "registration.py", "yx_nodes/*.py", "backend/*.py", "web/**/*.js", "web/**/*.css")


def install(dest: Path):
    dest = dest.resolve()
    if dest.name != "ComfyUI-YXNode" or (dest / ".git").exists() or dest == ROOT:
        raise ValueError(f"Not a deployment directory: {dest}")
    for pattern in RUNTIME:
        for source in ROOT.glob(pattern):
            target = dest / source.relative_to(ROOT)
            target.parent.mkdir(parents=True, exist_ok=True)
            copy2(source, target)

    for module in ("__init__", "routes", "search", "storage", "download"):
        (dest / "lora" / f"{module}.py").unlink(missing_ok=True)

    for module in ("routes", "search", "storage", "tasks"):
        (dest / "backend" / f"lora_{module}.py").unlink(missing_ok=True)

    # ComfyUI loads every deployed JS module, including obsolete extension entries.
    for path in ("js/lora_download.js", "js/lora_extract.js", "js/workflow_repair.js",
                 "js/yxnode_sidebar.js", "css/yxnode_sidebar.css",
                 "js/lora/download.js", "js/lora/scan.js", "js/lora/view.js"):
        (dest / "web" / path).unlink(missing_ok=True)


if __name__ == "__main__":
    install(Path(sys.argv[1]))
    print(f"Installed ComfyUI-YXNode: {sys.argv[1]}")

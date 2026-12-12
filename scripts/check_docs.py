"""Validate repository-local Markdown links and backtick paths in the task index."""

from pathlib import Path
import re
from urllib.parse import unquote, urlsplit


def check_docs(root: Path):
    agents = root / "AGENTS.md"
    index = root / "docs/INDEX.md"
    errors = []
    for doc in sorted({agents, root / "README.md", index, *root.glob("docs/**/*.md")}):
        text = doc.read_text(encoding="utf-8")
        if doc == agents and len(text.splitlines()) > 150:
            errors.append("AGENTS.md exceeds 150 lines")
        for line_num, line in enumerate(text.splitlines(), 1):
            for link in re.findall(r"\]\(([^)]+)\)", line):
                url = urlsplit(link)
                if url.scheme or not url.path:
                    continue
                path = (doc.parent / unquote(url.path)).resolve()
                if not path.is_relative_to(root) or not path.exists():
                    errors.append(f"{doc.name}:{line_num}: invalid link {link}")
            if doc == index:
                for path in re.findall(r"`([\w./-]+(?:/|\.(?:py|js|css|json|bat|md)))`", line):
                    if not (root / path).exists():
                        errors.append(f"INDEX.md:{line_num}: missing {path}")
    if errors:
        raise SystemExit("\n".join(errors))
    print("Docs: local links, task paths and AGENTS.md length OK", flush=True)

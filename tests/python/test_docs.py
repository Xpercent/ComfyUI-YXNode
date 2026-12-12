from pathlib import Path
import tempfile
import unittest

from scripts.check_docs import check_docs


class DocsTests(unittest.TestCase):
    def test_stale_task_routes_and_oversized_agent_guide_fail_together(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "docs").mkdir()
            (root / "AGENTS.md").write_text("line\n" * 151, encoding="utf-8")
            (root / "README.md").write_text("[intro](docs/INDEX.md)", encoding="utf-8")
            (root / "docs/INDEX.md").write_text(
                "[missing](old.md) | `web/js/old.js` | `python scripts/check.py`", encoding="utf-8"
            )
            with self.assertRaises(SystemExit) as error:
                check_docs(root)
            output = str(error.exception)
            self.assertIn("150", output)
            self.assertIn("old.md", output)
            self.assertIn("web/js/old.js", output)
            self.assertNotIn("README.md", output)

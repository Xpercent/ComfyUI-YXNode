from pathlib import Path
import tempfile
import unittest

from scripts.install import install


class InstallTests(unittest.TestCase):
    def test_upgrade_keeps_preferences_and_removes_duplicate_sidebar(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "ComfyUI-YXNode"
            legacy = dest / "web/js/yxnode_sidebar.js"
            legacy.parent.mkdir(parents=True)
            legacy.touch()
            config = dest / "config.json"
            config.write_text('{"user": 42}', encoding="utf-8")
            install(dest)
            self.assertFalse(legacy.exists())
            self.assertEqual(config.read_text(encoding="utf-8"), '{"user": 42}')
            self.assertEqual({p.name for p in dest.iterdir()}, {
                "config.json", "__init__.py", "registration.py", "lora", "yx_nodes", "web",
            })
            for entry in ("web/js/sidebar.js", "web/js/repair/view.js", "web/js/lora/view.js",
                          "web/css/sidebar.css", "lora/routes.py", "yx_nodes/mixed_loader.py"):
                self.assertTrue((dest / entry).is_file(), entry)

    def test_refuse_source_checkout(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "ComfyUI-YXNode"
            (dest / ".git").mkdir(parents=True)
            with self.assertRaises(ValueError):
                install(dest)
            self.assertFalse((dest / "web").exists())

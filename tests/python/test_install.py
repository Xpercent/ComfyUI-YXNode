from pathlib import Path
import tempfile
import unittest

from scripts.install import install


class InstallTests(unittest.TestCase):
    def test_upgrade_keeps_preferences_and_removes_duplicate_sidebar(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "ComfyUI-YXNode"
            obsolete = ("web/js/yxnode_sidebar.js", "web/js/lora/download.js", "web/js/lora/scan.js",
                        "web/js/lora/view.js", "backend/lora_routes.py", "backend/lora_search.py",
                        "backend/lora_storage.py", "backend/lora_tasks.py")
            for name in obsolete:
                legacy = dest / name
                legacy.parent.mkdir(parents=True, exist_ok=True)
                legacy.touch()
            config = dest / "config.json"
            config.write_text('{"user": 42}', encoding="utf-8")
            install(dest)
            for name in obsolete:
                self.assertFalse((dest / name).exists(), name)
            self.assertEqual(config.read_text(encoding="utf-8"), '{"user": 42}')
            self.assertEqual({p.name for p in dest.iterdir()}, {
                "config.json", "__init__.py", "registration.py", "backend", "yx_nodes", "web",
            })
            for entry in ("web/js/sidebar.js", "web/js/repair/view.js", "web/js/lora/extract.js",
                          "web/css/sidebar.css", "web/js/lora/loaders.js", "backend/download.py",
                          "yx_nodes/mixed_loader.py", "web/js/models/view.js",
                          "backend/model_routes.py", "web/js/models/download.js", "web/js/models/scan.js",
                          "backend/model_search.py", "backend/model_storage.py", "backend/model_tasks.py"):
                self.assertTrue((dest / entry).is_file(), entry)

    def test_upgrade_removes_old_package_files_but_keeps_unrelated_content(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "ComfyUI-YXNode"
            previous = dest / "lora"
            previous.mkdir(parents=True)
            (previous / "download.py").touch()
            (previous / "my_settings.json").touch()
            install(dest)
            self.assertFalse((previous / "download.py").exists())
            self.assertTrue((previous / "my_settings.json").is_file())

    def test_refuse_source_checkout(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "ComfyUI-YXNode"
            (dest / ".git").mkdir(parents=True)
            with self.assertRaises(ValueError):
                install(dest)
            self.assertFalse((dest / "web").exists())

import asyncio
import json
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import URLError

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
try:
    from backend import download, lora_routes as routes, lora_search as search, lora_storage as storage
finally:
    sys.path.pop(0)

FILENAME = "Moss-Afterlight-V1.safetensors"
REFERENCE = f"MOSS/画风/{FILENAME}"
MIRROR = f"https://hf-mirror.net/owner/repo/resolve/main/{FILENAME}?download=true"
MATCH = {"state": "ready", "url": MIRROR, "source": search.ARCHIVE + "/sha256/" + "a" * 64}


class EndpointTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        base = Path(self.temp.name).resolve()
        self.root = base / "primary"
        self.extra = base / "共享 LoRA"
        for directory in (self.root, self.extra):
            directory.mkdir()
        self.config = base / "config.json"
        config_patch = patch.object(storage, "CONFIG_PATH", self.config)
        config_patch.start()
        self.addCleanup(config_patch.stop)
        self.folders = types.ModuleType("folder_paths")
        self.folders.get_folder_paths = Mock(return_value=[str(self.root), str(self.extra)])
        app = web.Application()
        table = web.RouteTableDef()
        with patch.dict(sys.modules, {"folder_paths": self.folders}):
            routes.register_routes(table)
        app.add_routes(table)
        self.client = TestClient(TestServer(app))
        await self.client.start_server()

    async def asyncTearDown(self):
        await self.client.close()
        self.temp.cleanup()

    async def post(self, action, payload, status=200):
        response = await self.client.post(f"/yxnode/loras/{action}", json=payload)
        self.assertEqual(response.status, status)
        return await response.json()

    async def settings(self, status=200):
        response = await self.client.get("/yxnode/loras/settings")
        self.assertEqual(response.status, status)
        return await response.json()

    async def test_directory_settings_persist_and_preserve_other_keys(self):
        default = await self.settings()
        self.assertEqual(default, {"directories": [str(self.root), str(self.extra)], "directory": str(self.root)})
        self.assertFalse(self.config.exists())
        self.config.write_text('{"other": true}', encoding="utf-8")
        selected = await self.post("settings", {"directory": str(self.extra)})
        self.assertEqual(selected["directory"], str(self.extra))
        self.assertEqual(json.loads(self.config.read_text(encoding="utf-8")), {
            "lora_download_directory": str(self.extra), "other": True,
        })
        self.assertEqual(await self.settings(), selected)

    async def test_unregistered_and_missing_directories(self):
        await self.post("settings", {"directory": str(self.extra)})
        with patch.object(download, "flux_rpc") as rpc:
            for invalid in (str(self.config.parent), None):
                self.assertIn("error", await self.post("settings", {"directory": invalid}, 400))
                self.assertIn("error", await self.post("download", {"names": [FILENAME], "directory": invalid}, 400))
            rpc.assert_not_called()
        self.assertEqual((await self.settings())["directory"], str(self.extra))
        self.folders.get_folder_paths.return_value = [str(self.root)]
        self.assertEqual(await self.settings(), {"directories": [str(self.root)], "directory": str(self.root)})
        self.folders.get_folder_paths.return_value = []
        self.assertEqual(await self.settings(), {"directories": [], "directory": None})
        self.assertIn("error", await self.post("download", {"names": [FILENAME]}, 400))

    async def test_invalid_config_surfaces_error_without_overwriting(self):
        self.config.write_text("[]", encoding="utf-8")
        self.assertIn("error", await self.settings(500))
        self.assertIn("error", await self.post("settings", {"directory": str(self.extra)}, 500))
        self.assertEqual(self.config.read_text(encoding="utf-8"), "[]")

    async def test_directory_applies_only_to_new_downloads(self):
        await self.post("settings", {"directory": str(self.extra)})
        with patch.object(search, "lookup_file", return_value=MATCH), patch.object(download, "flux_rpc", side_effect=["gid-1", {"status": "active"}, "gid-2"]) as rpc:
            first = await self.post("download", {"names": [REFERENCE]})
            await self.post("settings", {"directory": str(self.root)})
            second = await self.post("download", {"names": [REFERENCE, FILENAME], "directory": str(self.root)})
        first_task, second_task = second["items"]
        self.assertEqual(first_task["gid"], first["items"][0]["gid"])
        self.assertEqual(second_task["gid"], "gid-2")
        targets = [params[1]["dir"] for method, params in (call.args for call in rpc.call_args_list) if method == "aria2.addUri"]
        self.assertEqual(targets, [(self.extra / "MOSS" / "画风").as_posix(), self.root.as_posix()])

    async def test_scan_still_searches_all_registered_directories(self):
        (self.extra / FILENAME).write_bytes(b"local")
        self.assertEqual((await self.post("scan", {"names": [FILENAME]}))["items"], [])

    async def test_scan_prefix_local_presence_and_deduplication(self):
        (self.root / "local.pt").write_bytes(b"local")
        data = await self.post("scan", {"names": [REFERENCE.replace("/", "\\"), REFERENCE, "local.pt"]})
        self.assertEqual(data["items"], [{"path": REFERENCE, "name": FILENAME, "state": "pending"}])
        self.assertEqual((await self.post("scan", {"names": []}))["items"], [])

    async def test_partial_download_is_missing(self):
        (self.root / FILENAME).write_bytes(b"partial")
        (self.root / f"{FILENAME}.aria2").touch()
        self.assertEqual(len((await self.post("scan", {"names": [FILENAME]}))["items"]), 1)

    async def test_lookup_strips_prefix_and_returns_only_mirror(self):
        with patch.object(search, "lookup_file", return_value=MATCH) as lookup:
            data = await self.post("lookup", {"name": REFERENCE.replace("/", "\\")})
        lookup.assert_called_once_with(FILENAME)
        self.assertEqual(data["url"], MIRROR)
        self.assertEqual(data["path"], REFERENCE)

    async def test_lookup_failure_is_reported_and_retryable(self):
        with patch.object(search, "lookup_file", side_effect=URLError("offline")):
            self.assertIn("error", await self.post("lookup", {"name": FILENAME}, 502))
        with patch.object(search, "lookup_file", return_value=MATCH):
            self.assertEqual((await self.post("lookup", {"name": FILENAME}))["state"], "ready")

    async def test_download_to_original_subfolder_and_concurrent_deduplication(self):
        calls = []
        def rpc(method, params):
            calls.append((method, params))
            return "gid-1" if method == "aria2.addUri" else {"status": "active"}
        with patch.object(search, "lookup_file", return_value=MATCH), patch.object(download, "flux_rpc", side_effect=rpc):
            first, second = await asyncio.gather(self.post("download", {"names": [REFERENCE]}), self.post("download", {"names": [REFERENCE]}))
        additions = [params for method, params in calls if method == "aria2.addUri"]
        self.assertEqual(len(additions), 1)
        self.assertEqual(additions[0][0], [MIRROR])
        self.assertEqual(additions[0][1]["dir"], (self.root / "MOSS" / "画风").as_posix())
        self.assertEqual(additions[0][1]["out"], FILENAME)
        self.assertEqual(additions[0][1]["auto-file-renaming"], "false")
        self.assertEqual(first["items"][0]["gid"], second["items"][0]["gid"])

    async def test_batch_partial_failure_and_retry(self):
        with patch.object(search, "lookup_file", return_value=MATCH), patch.object(download, "flux_rpc", side_effect=[ValueError("offline"), "gid-2"]):
            data = await self.post("download", {"names": [REFERENCE, FILENAME]})
        self.assertEqual([item["state"] for item in data["items"]], ["error", "waiting"])
        with patch.object(search, "lookup_file", return_value=MATCH), patch.object(download, "flux_rpc", return_value="gid-3"):
            self.assertEqual((await self.post("download", {"names": [REFERENCE]}))["items"][0]["state"], "waiting")

    async def test_no_link_never_submits_download(self):
        with patch.object(search, "lookup_file", return_value={"state": "no_huggingface"}), patch.object(download, "flux_rpc") as rpc:
            self.assertEqual((await self.post("download", {"names": [FILENAME]}))["items"][0]["state"], "error")
        rpc.assert_not_called()

    async def start_download(self):
        with patch.object(search, "lookup_file", return_value=MATCH), patch.object(download, "flux_rpc", return_value="gid-1"):
            await self.post("download", {"names": [FILENAME]})

    async def test_status_unknown_length_completion_and_removed_file(self):
        await self.start_download()
        with patch.object(download, "flux_rpc", return_value={"status": "active", "completedLength": "120", "totalLength": "0"}):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["completed"], "120")
        (self.root / FILENAME).write_bytes(b"complete")
        with patch.object(download, "flux_rpc", return_value={"status": "complete"}):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "complete")
            (self.root / FILENAME).unlink()
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "removed")

    async def test_missing_task_and_unavailable_rpc(self):
        await self.start_download()
        with patch.object(download, "flux_rpc", side_effect=download.FluxRpcError("GID gid-1 is not found")):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "removed")
        with patch.object(download, "flux_rpc", side_effect=ValueError("offline")):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "unavailable")

    async def test_completed_copy_in_second_root_wins_over_partial(self):
        (self.root / FILENAME).write_bytes(b"partial")
        (self.root / f"{FILENAME}.aria2").touch()
        (self.extra / FILENAME).write_bytes(b"complete")
        self.assertEqual((await self.post("scan", {"names": [FILENAME]}))["items"], [])
        with patch.object(download, "flux_rpc") as rpc:
            data = await self.post("download", {"names": [FILENAME]})
        self.assertEqual(data["items"][0]["state"], "complete")
        rpc.assert_not_called()

    async def test_stale_completion_no_longer_masks_missing_file(self):
        await self.start_download()
        path = self.root / FILENAME
        path.touch()
        with patch.object(download, "flux_rpc", return_value={"status": "complete"}):
            await self.post("status", {"names": [FILENAME]})
        path.unlink()
        lookup = await self.post("lookup", {"name": FILENAME})
        self.assertEqual(lookup["task"]["state"], "removed")
        with patch.object(download, "flux_rpc", return_value="gid-2"):
            data = await self.post("download", {"names": [FILENAME]})
        self.assertEqual(data["items"][0]["gid"], "gid-2")

    async def test_failed_task_replaced_by_local_file(self):
        await self.start_download()
        with patch.object(download, "flux_rpc", return_value={"status": "error"}):
            await self.post("status", {"names": [FILENAME]})
        (self.extra / FILENAME).touch()
        self.assertEqual((await self.post("scan", {"names": [FILENAME]}))["items"], [])
        self.assertEqual((await self.post("download", {"names": [FILENAME]}))["items"][0]["state"], "complete")

    async def test_delayed_poll_cannot_replace_retried_task(self):
        await self.start_download()
        started = asyncio.Event()
        release = threading.Event()
        loop = asyncio.get_running_loop()

        def slow_poll(method, params):
            loop.call_soon_threadsafe(started.set)
            release.wait(5)
            return {"status": "active"}

        payload = {"names": [FILENAME]}
        with patch.object(download, "flux_rpc", side_effect=slow_poll):
            poll = asyncio.create_task(self.post("status", payload))
            try:
                await asyncio.wait_for(started.wait(), 3)
                with patch.object(download, "flux_rpc", side_effect=[{"status": "error"}, "gid-2"]):
                    retried = await self.post("download", payload)
            finally:
                release.set()
            delayed = await poll
        self.assertEqual(retried["items"][0]["gid"], "gid-2")
        self.assertEqual(delayed, retried)
        self.assertEqual((await self.post("lookup", {"name": FILENAME}))["task"]["gid"], "gid-2")

    async def test_aliases_do_not_duplicate_registered_roots(self):
        self.folders.get_folder_paths.return_value.extend([str(self.extra / ".." / self.root.name), ""])
        self.assertEqual((await self.settings())["directories"], [str(self.root), str(self.extra)])

    async def test_input_validation(self):
        for action, body in [("scan", {"names": "bad"}), ("download", {"names": ["../bad.pt"]}), ("lookup", {"name": None})]:
            self.assertIn("error", await self.post(action, body, 400))


if __name__ == "__main__":
    unittest.main()

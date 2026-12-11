import asyncio
import importlib.util
import json
import sys
import tempfile
import threading
import types
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import URLError

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

ROOT = Path(__file__).resolve().parents[1]
FOLDERS = types.ModuleType("folder_paths")
FOLDERS.get_full_path = Mock(return_value=None)
FOLDERS.get_folder_paths = Mock()
SERVER = types.ModuleType("server")
SERVER.PromptServer = types.SimpleNamespace(instance=types.SimpleNamespace(routes=web.RouteTableDef()))
SPEC = importlib.util.spec_from_file_location("yxnode_lora_tested", ROOT / "lora_download.py")
LORA = importlib.util.module_from_spec(SPEC)
with patch.dict(sys.modules, {"folder_paths": FOLDERS, "server": SERVER}):
    SPEC.loader.exec_module(LORA)

FILENAME = "Moss-Afterlight-V1.safetensors"
REFERENCE = f"MOSS/画风/{FILENAME}"
SHA_PATH = "/sha256/" + "a" * 64
HF_URL = f"https://huggingface.co/owner/repo/resolve/main/{FILENAME}"
MIRROR = f"https://hf-mirror.net/owner/repo/resolve/main/{FILENAME}?download=true"
ENTRY = {"name": FILENAME, "type": "LORA", "url": SHA_PATH}
MATCH = {"state": "ready", "url": MIRROR, "source": LORA.ARCHIVE + SHA_PATH}


class LookupTests(unittest.TestCase):
    def setUp(self):
        LORA._LOOKUPS.clear()

    def test_windows_and_unix_prefixes(self):
        self.assertEqual(LORA.model_reference(r"MOSS\画风\Moss-Afterlight-V1.safetensors"), REFERENCE)
        self.assertEqual(LORA.model_reference(REFERENCE), REFERENCE)

    def test_reject_outside_paths(self):
        for name in ["../model.pt", "/model.pt", "C:\\model.pt", "a/../model.pt", "a//model.pt", "a/file.txt", None]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                LORA.model_reference(name)

    def test_hf_mirror_conversion(self):
        url = "https://huggingface.co/Kutches/Anim4/blob/main/wlop-2_v1_epoch15.safetensors?download=false&x=1#file"
        self.assertEqual(LORA.mirror_url(url, "wlop-2_v1_epoch15.safetensors"),
                         "https://hf-mirror.net/Kutches/Anim4/resolve/main/wlop-2_v1_epoch15.safetensors?x=1&download=true")
        self.assertEqual(LORA.mirror_url(HF_URL, FILENAME), MIRROR)

    def test_reject_wrong_host_filename_or_repository_page(self):
        for url in [HF_URL.replace("huggingface.co", "huggingface.co.evil.test"),
                    HF_URL.replace(FILENAME, "other.safetensors"), "https://huggingface.co/owner/repo", None]:
            self.assertIsNone(LORA.mirror_url(url, FILENAME))

    def test_exact_match_and_skip_renamed_hf_file(self):
        def page(path, params=None):
            if path == "/search":
                self.assertEqual(params["q"], FILENAME)
                self.assertEqual(params["rating"], "all")
                return {"data": {"results": [ENTRY, ENTRY], "total_hits": 2}}
            return {"files": [{"filename": "renamed.safetensors", "url": HF_URL},
                              {"filename": FILENAME, "url": HF_URL}]}
        with patch.object(LORA, "archive_page", side_effect=page) as archive:
            self.assertEqual(LORA.lookup_file(FILENAME), MATCH)
            self.assertEqual(LORA.lookup_file(FILENAME), MATCH)
            self.assertEqual(archive.call_count, 2)

    def test_no_huggingface_and_not_found(self):
        with patch.object(LORA, "archive_page", side_effect=[
            {"data": {"results": [ENTRY], "total_hits": 1}},
            {"files": [{"filename": FILENAME, "url": "https://civitai.com/api/download/models/1"}]},
        ]):
            self.assertEqual(LORA.lookup_file(FILENAME), {"state": "no_huggingface"})
        with patch.object(LORA, "archive_page", return_value={"data": {"results": [
            {**ENTRY, "name": FILENAME.lower()}, {**ENTRY, "type": "CHECKPOINT"}], "total_hits": 2}}):
            self.assertEqual(LORA.lookup_file("another.safetensors"), {"state": "not_found"})

    def test_pagination_and_duplicate_hashes(self):
        with patch.object(LORA, "archive_page", side_effect=[
            {"data": {"results": [ENTRY, ENTRY], "total_hits": 3}},
            {"files": []},
            {"data": {"results": [ENTRY], "total_hits": 3}},
        ]) as archive:
            self.assertEqual(LORA.lookup_file(FILENAME), {"state": "no_huggingface"})
            self.assertEqual(archive.call_count, 3)
            self.assertEqual(archive.call_args.args[1]["page"], 2)

    def test_encoded_filename(self):
        self.assertEqual(LORA.mirror_url("https://huggingface.co/a/b/resolve/main/%E7%94%BB%E9%A3%8E.safetensors", "画风.safetensors"),
                         "https://hf-mirror.net/a/b/resolve/main/%E7%94%BB%E9%A3%8E.safetensors?download=true")

    def test_archive_html_parser(self):
        parser = LORA.NextDataParser()
        parser.feed('<script src="x"></script><script type="application/json" id="__NEXT_DATA__">{"props":{"pageProps":{"files":[]}}}</script>')
        self.assertEqual(json.loads("".join(parser.parts))["props"]["pageProps"], {"files": []})

    def test_fluxdown_wire_protocol(self):
        received = []
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                received.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"jsonrpc":"2.0","id":"yxnode","result":"gid-1"}')

            def log_message(self, *args):
                pass
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.dict("os.environ", {"FLUXDOWN_RPC": f"http://127.0.0.1:{server.server_port}/jsonrpc"}):
                self.assertEqual(LORA.flux_rpc("aria2.addUri", [[MIRROR], {"out": FILENAME}]), "gid-1")
            self.assertEqual(received[0]["method"], "aria2.addUri")
            self.assertEqual(received[0]["params"], [[MIRROR], {"out": FILENAME}])
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_package_import_and_node_registration(self):
        package_spec = importlib.util.spec_from_file_location("yxnode_package_test", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)])
        package = importlib.util.module_from_spec(package_spec)
        execution = types.ModuleType("comfy_execution.graph_utils")
        execution.ExecutionBlocker = type("ExecutionBlocker", (), {})
        server = types.ModuleType("server")
        server.PromptServer = types.SimpleNamespace(instance=types.SimpleNamespace(routes=web.RouteTableDef()))
        with patch.dict(sys.modules, {"yxnode_package_test": package, "nodes": types.ModuleType("nodes"),
                                     "folder_paths": FOLDERS, "server": server,
                                     "comfy_execution": types.ModuleType("comfy_execution"), "comfy_execution.graph_utils": execution}):
            package_spec.loader.exec_module(package)
        self.assertEqual(set(package.NODE_CLASS_MAPPINGS), {"UNetCheckpointMixedLoader", "LoadSaveImage", "CLIPTextEncodePositiveNegative"})
        self.assertEqual(package.WEB_DIRECTORY, "./web")
        self.assertEqual({r.path for r in server.PromptServer.instance.routes},
                         {f"/yxnode/loras/{action}" for action in ["scan", "lookup", "download", "status", "settings"]})


class EndpointTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        LORA._LOOKUPS.clear()
        LORA._SEARCHES.clear()
        LORA._TASKS.clear()
        LORA._DOWNLOAD_LOCK = asyncio.Lock()
        LORA._SETTINGS_LOCK = asyncio.Lock()
        self.temp = tempfile.TemporaryDirectory()
        base = Path(self.temp.name).resolve()
        self.root = base / "primary"
        self.extra = base / "共享 LoRA"
        for directory in (self.root, self.extra):
            directory.mkdir()
        self.config = base / "config.json"
        config_patch = patch.object(LORA, "CONFIG_PATH", self.config)
        config_patch.start()
        self.addCleanup(config_patch.stop)
        FOLDERS.get_folder_paths.return_value = [str(self.root), str(self.extra)]
        FOLDERS.get_full_path.side_effect = lambda kind, name: next(
            (str(path) for directory in FOLDERS.get_folder_paths.return_value
             if (path := Path(directory) / name).is_file()), None)
        app = web.Application()
        app.add_routes(SERVER.PromptServer.instance.routes)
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
        with patch.object(LORA, "flux_rpc") as rpc:
            for invalid in (str(self.config.parent), None):
                self.assertIn("error", await self.post("settings", {"directory": invalid}, 400))
                self.assertIn("error", await self.post("download", {"names": [FILENAME], "directory": invalid}, 400))
            rpc.assert_not_called()
        self.assertEqual((await self.settings())["directory"], str(self.extra))
        FOLDERS.get_folder_paths.return_value = [str(self.root)]
        self.assertEqual(await self.settings(), {"directories": [str(self.root)], "directory": str(self.root)})
        FOLDERS.get_folder_paths.return_value = []
        self.assertEqual(await self.settings(), {"directories": [], "directory": None})
        self.assertIn("error", await self.post("download", {"names": [FILENAME]}, 400))

    async def test_invalid_config_surfaces_error_without_overwriting(self):
        self.config.write_text("[]", encoding="utf-8")
        self.assertIn("error", await self.settings(500))
        self.assertIn("error", await self.post("settings", {"directory": str(self.extra)}, 500))
        self.assertEqual(self.config.read_text(encoding="utf-8"), "[]")

    async def test_directory_applies_only_to_new_downloads(self):
        await self.post("settings", {"directory": str(self.extra)})
        with patch.object(LORA, "lookup_file", return_value=MATCH), patch.object(LORA, "flux_rpc", side_effect=["gid-1", {"status": "active"}, "gid-2"]) as rpc:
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
        with patch.object(LORA, "lookup_file", return_value=MATCH) as lookup:
            data = await self.post("lookup", {"name": REFERENCE.replace("/", "\\")})
        lookup.assert_called_once_with(FILENAME)
        self.assertEqual(data["url"], MIRROR)
        self.assertEqual(data["path"], REFERENCE)

    async def test_lookup_failure_is_reported_and_retryable(self):
        with patch.object(LORA, "lookup_file", side_effect=URLError("offline")):
            self.assertIn("error", await self.post("lookup", {"name": FILENAME}, 502))
        with patch.object(LORA, "lookup_file", return_value=MATCH):
            self.assertEqual((await self.post("lookup", {"name": FILENAME}))["state"], "ready")

    async def test_download_to_original_subfolder_and_concurrent_deduplication(self):
        calls = []
        def rpc(method, params):
            calls.append((method, params))
            return "gid-1" if method == "aria2.addUri" else {"status": "active"}
        with patch.object(LORA, "lookup_file", return_value=MATCH), patch.object(LORA, "flux_rpc", side_effect=rpc):
            first, second = await asyncio.gather(self.post("download", {"names": [REFERENCE]}), self.post("download", {"names": [REFERENCE]}))
        additions = [params for method, params in calls if method == "aria2.addUri"]
        self.assertEqual(len(additions), 1)
        self.assertEqual(additions[0][0], [MIRROR])
        self.assertEqual(additions[0][1]["dir"], (self.root / "MOSS" / "画风").as_posix())
        self.assertEqual(additions[0][1]["out"], FILENAME)
        self.assertEqual(additions[0][1]["auto-file-renaming"], "false")
        self.assertEqual(first["items"][0]["gid"], second["items"][0]["gid"])

    async def test_batch_partial_failure_and_retry(self):
        with patch.object(LORA, "lookup_file", return_value=MATCH), patch.object(LORA, "flux_rpc", side_effect=[ValueError("offline"), "gid-2"]):
            data = await self.post("download", {"names": [REFERENCE, FILENAME]})
        self.assertEqual([item["state"] for item in data["items"]], ["error", "waiting"])
        with patch.object(LORA, "lookup_file", return_value=MATCH), patch.object(LORA, "flux_rpc", return_value="gid-3"):
            self.assertEqual((await self.post("download", {"names": [REFERENCE]}))["items"][0]["state"], "waiting")

    async def test_no_link_never_submits_download(self):
        with patch.object(LORA, "lookup_file", return_value={"state": "no_huggingface"}), patch.object(LORA, "flux_rpc") as rpc:
            self.assertEqual((await self.post("download", {"names": [FILENAME]}))["items"][0]["state"], "error")
        rpc.assert_not_called()

    async def test_status_unknown_length_completion_and_removed_file(self):
        LORA._TASKS[FILENAME] = {"gid": "gid-1", "state": "waiting"}
        with patch.object(LORA, "flux_rpc", return_value={"status": "active", "completedLength": "120", "totalLength": "0"}):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["completed"], "120")
        (self.root / FILENAME).write_bytes(b"complete")
        with patch.object(LORA, "flux_rpc", return_value={"status": "complete"}):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "complete")
            (self.root / FILENAME).unlink()
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "removed")

    async def test_missing_task_and_unavailable_rpc(self):
        LORA._TASKS[FILENAME] = {"gid": "gid-1", "state": "active"}
        with patch.object(LORA, "flux_rpc", side_effect=LORA.FluxRpcError("GID gid-1 is not found")):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "removed")
        with patch.object(LORA, "flux_rpc", side_effect=ValueError("offline")):
            self.assertEqual((await self.post("status", {"names": [FILENAME]}))["items"][0]["state"], "unavailable")

    async def test_input_validation(self):
        for action, body in [("scan", {"names": "bad"}), ("download", {"names": ["../bad.pt"]}), ("lookup", {"name": None})]:
            self.assertIn("error", await self.post(action, body, 400))


if __name__ == "__main__":
    unittest.main()

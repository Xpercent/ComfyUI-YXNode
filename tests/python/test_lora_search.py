import asyncio
import importlib.util
import json
import sys
import threading
import types
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import URLError

from aiohttp import web

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
try:
    from backend import download, lora_search as search, lora_storage as storage
finally:
    sys.path.pop(0)

FILENAME = "Moss-Afterlight-V1.safetensors"
REFERENCE = f"MOSS/画风/{FILENAME}"
SHA_PATH = "/sha256/" + "a" * 64
HF_URL = f"https://huggingface.co/owner/repo/resolve/main/{FILENAME}"
MIRROR = f"https://hf-mirror.net/owner/repo/resolve/main/{FILENAME}?download=true"
ENTRY = {"name": FILENAME, "type": "LORA", "url": SHA_PATH}
MATCH = {"state": "ready", "url": MIRROR, "source": search.ARCHIVE + SHA_PATH}


class LookupTests(unittest.IsolatedAsyncioTestCase):

    async def test_cancelled_waiter_does_not_poison_next_lookup(self):
        service = search.Search()
        started = asyncio.Event()
        release = threading.Event()
        loop = asyncio.get_running_loop()

        def interrupted(filename):
            loop.call_soon_threadsafe(started.set)
            release.wait(5)
            raise URLError("offline")

        with patch.object(search, "lookup_file", side_effect=interrupted):
            request = asyncio.create_task(service.lookup(FILENAME))
            await asyncio.wait_for(started.wait(), 3)
            worker = service.pending[FILENAME]
            request.cancel()
            try:
                with self.assertRaises(asyncio.CancelledError):
                    await request
            finally:
                release.set()
            with self.assertRaises(URLError):
                await worker
        with patch.object(search, "lookup_file", return_value=MATCH):
            self.assertEqual(await service.lookup(FILENAME), MATCH)

    async def test_expired_negative_match_is_requeried(self):
        service = search.Search()
        with patch.object(search, "time") as clock, patch.object(search, "lookup_file", side_effect=[{"state": "not_found"}, MATCH]):
            clock.monotonic.return_value = 1
            self.assertEqual((await service.lookup(FILENAME))["state"], "not_found")
            clock.monotonic.return_value = 902
            self.assertEqual(await service.lookup(FILENAME), MATCH)

    def test_windows_and_unix_prefixes(self):
        self.assertEqual(storage.model_reference(r"MOSS\画风\Moss-Afterlight-V1.safetensors"), REFERENCE)
        self.assertEqual(storage.model_reference(REFERENCE), REFERENCE)

    def test_reject_outside_paths(self):
        for name in ["../model.pt", "/model.pt", "C:\\model.pt", "a/../model.pt", "a//model.pt", "a/file.txt", None]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                storage.model_reference(name)

    def test_hf_mirror_conversion(self):
        url = "https://huggingface.co/Kutches/Anim4/blob/main/wlop-2_v1_epoch15.safetensors?download=false&x=1#file"
        self.assertEqual(search.mirror_url(url, "wlop-2_v1_epoch15.safetensors"),
                         "https://hf-mirror.net/Kutches/Anim4/resolve/main/wlop-2_v1_epoch15.safetensors?x=1&download=true")
        self.assertEqual(search.mirror_url(HF_URL, FILENAME), MIRROR)

    def test_reject_wrong_host_filename_or_repository_page(self):
        for url in [HF_URL.replace("huggingface.co", "huggingface.co.evil.test"),
                    HF_URL.replace(FILENAME, "other.safetensors"), "https://huggingface.co/owner/repo", None]:
            self.assertIsNone(search.mirror_url(url, FILENAME))

    async def test_exact_match_and_skip_renamed_hf_file(self):
        def page(path, params=None):
            if path == "/search":
                self.assertEqual(params["q"], FILENAME)
                self.assertEqual(params["rating"], "all")
                return {"data": {"results": [ENTRY, ENTRY], "total_hits": 2}}
            return {"files": [{"filename": "renamed.safetensors", "url": HF_URL},
                              {"filename": FILENAME, "url": HF_URL}]}
        with patch.object(search, "archive_page", side_effect=page) as archive:
            service = search.Search()
            self.assertEqual(await service.lookup(FILENAME), MATCH)
            self.assertEqual(await service.lookup(FILENAME), MATCH)
            self.assertEqual(archive.call_count, 2)

    def test_no_huggingface_and_not_found(self):
        with patch.object(search, "archive_page", side_effect=[
            {"data": {"results": [ENTRY], "total_hits": 1}},
            {"files": [{"filename": FILENAME, "url": "https://civitai.com/api/download/models/1"}]},
        ]):
            self.assertEqual(search.lookup_file(FILENAME), {"state": "no_huggingface"})
        with patch.object(search, "archive_page", return_value={"data": {"results": [
            {**ENTRY, "name": FILENAME.lower()}, {**ENTRY, "type": "CHECKPOINT"}], "total_hits": 2}}):
            self.assertEqual(search.lookup_file("another.safetensors"), {"state": "not_found"})

    def test_pagination_and_duplicate_hashes(self):
        with patch.object(search, "archive_page", side_effect=[
            {"data": {"results": [ENTRY, ENTRY], "total_hits": 3}},
            {"files": []},
            {"data": {"results": [ENTRY], "total_hits": 3}},
        ]) as archive:
            self.assertEqual(search.lookup_file(FILENAME), {"state": "no_huggingface"})
            self.assertEqual(archive.call_count, 3)
            self.assertEqual(archive.call_args.args[1]["page"], 2)

    def test_encoded_filename(self):
        self.assertEqual(search.mirror_url("https://huggingface.co/a/b/resolve/main/%E7%94%BB%E9%A3%8E.safetensors", "画风.safetensors"),
                         "https://hf-mirror.net/a/b/resolve/main/%E7%94%BB%E9%A3%8E.safetensors?download=true")

    def test_archive_html_parser(self):
        parser = search.NextDataParser()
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
                self.assertEqual(download.flux_rpc("aria2.addUri", [[MIRROR], {"out": FILENAME}]), "gid-1")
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
                                     "folder_paths": types.ModuleType("folder_paths"), "server": server,
                                     "comfy_execution": types.ModuleType("comfy_execution"), "comfy_execution.graph_utils": execution}):
            package_spec.loader.exec_module(package)
        self.assertEqual(set(package.NODE_CLASS_MAPPINGS), {"UNetCheckpointMixedLoader", "LoadSaveImage", "CLIPTextEncodePositiveNegative"})
        self.assertEqual(package.WEB_DIRECTORY, "./web")
        self.assertEqual({r.path for r in server.PromptServer.instance.routes},
                         {f"/yxnode/loras/{action}" for action in ["scan", "lookup", "download", "status", "settings"]})


if __name__ == "__main__":
    unittest.main()

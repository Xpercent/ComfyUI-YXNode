import asyncio
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from backend import download, model_routes, model_search


CATEGORIES = ("diffusion_models", "checkpoints", "text_encoders", "vae", "loras", "upscale_models")
HF = "https://huggingface.co/org/repo/blob/main/"
NAME = "shared.safetensors"
URL = HF + NAME
MIRROR = "https://hf-mirror.net/org/repo/resolve/main/shared.safetensors?download=true"


class Models(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.roots = {key: [str(self.base / key)] for key in (*CATEGORIES, "custom_nodes")}
        self.extra = self.base / "extra"
        self.extra.mkdir()
        self.roots["vae"].append(str(self.extra))
        host = SimpleNamespace(folder_names_and_paths=self.roots, get_folder_paths=self.roots.__getitem__)
        routes = web.RouteTableDef()
        with patch.dict(sys.modules, {"folder_paths": host}):
            model_routes.register_routes(routes)
        app = web.Application()
        app.add_routes(routes)
        self.client = TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def post(self, action, data):
        response = await self.client.post("/yxnode/models/" + action, json=data)
        self.assertEqual(response.status, 200, await response.text())
        return await response.json()

    async def test_only_matching_category_and_complete_file_suppress_missing(self):
        rows = [{"category": category, "path": NAME} for category in CATEGORIES]
        (self.extra / NAME).touch()
        result = await self.post("scan", {"items": [*rows, {**rows[0], "hint": URL},
                                                   {"path": "../bad.pt"}, {"path": "unclear.onnx"}]})
        self.assertEqual(set(result["directories"]), set(CATEGORIES))
        self.assertEqual([item.get("category") for item in result["items"]],
                         [*CATEGORIES[:3], "loras", "upscale_models", None, None])
        self.assertEqual(result["items"][0]["hint"], MIRROR)
        self.assertEqual([item["state"] for item in result["items"][-2:]], ["unclassified", "invalid"])
        (self.extra / (NAME + ".aria2")).touch()
        result = await self.post("scan", {"items": [rows[3]]})
        self.assertEqual(result["items"][0]["state"], "pending")

    async def test_download_preserves_paths_and_checks_all_six_destinations(self):
        rows = []
        files = []
        for category in CATEGORIES:
            name = "x4.pth" if category == "upscale_models" else NAME
            root = self.roots[category][-1]
            rows.append({"category": category, "root": root, "path": "art\\" + name, "url": HF + name})
            files.append(Path(root) / "art" / name)
        with patch.object(download, "submit", side_effect=[str(n) for n in range(6)]) as submit:
            jobs = await self.post("download", {"items": rows})
            self.assertEqual([call.args[1] for call in submit.call_args_list], files)
            self.assertEqual([job["gid"] for job in jobs["items"]], list(map(str, range(6))))
            self.assertEqual(submit.call_args_list[0].args[0], MIRROR)
            with patch.object(download, "task_status", side_effect=OSError("offline")):
                retry = await self.post("download", {"items": rows[:1]})
                self.assertEqual(retry["items"][0]["state"], "unavailable")
                self.assertEqual(submit.call_count, 6)
        files[1].parent.mkdir(parents=True)
        files[1].touch()
        with patch.object(download, "task_status", side_effect=lambda gid: {"gid": gid, "state": "complete"}):
            result = await self.post("status", {"items": rows[:2]})
            self.assertEqual([task["state"] for task in result["items"]], ["removed", "complete"])

    async def test_reject_cross_category_and_untrusted_downloads(self):
        row = {"category": "loras", "path": NAME, "url": URL}
        bad = [{"category": "custom_nodes"}, {"root": str(self.extra)}, {"path": "../" + NAME},
               {"path": "C:\\" + NAME}, {"path": "a/CON/" + NAME}, {"url": HF + "different.pt"},
               {"url": URL.replace("huggingface.co", "huggingface.co.evil.test")}, {"path": "x.py", "url": HF + "x.py"}]
        with patch.object(download, "submit") as submit:
            result = await self.post("download", {"items": [row | invalid for invalid in bad]})
            self.assertEqual([task["state"] for task in result["items"]], ["error"] * len(bad))
            submit.assert_not_called()

    def test_encoded_filename(self):
        encoded = "%E7%94%BB%E9%A3%8E.safetensors"
        self.assertEqual(model_search.mirror(HF + encoded, "画风.safetensors"),
                         f"https://hf-mirror.net/org/repo/resolve/main/{encoded}?download=true")

    def test_archive_html_parser(self):
        html = b'<script src="x"></script><script id="__NEXT_DATA__">{"props":{"pageProps":{"files":[]}}}</script>'
        with patch.object(model_search, "urlopen", return_value=io.BytesIO(html)):
            self.assertEqual(model_search.archive_page("/search"), {"files": []})

    async def test_workflow_then_category_specific_catalog_then_archive(self):
        data = {"models": [{"filename": NAME, "url": URL, "type": "clip", "save_path": "default"}]}
        path = "/sha256/" + "b" * 64
        pages = [{"data": {"results": [{"name": NAME, "type": "LORA", "url": path}]}},
                 {"files": [{"filename": NAME, "url": URL}]}]
        with patch.object(model_search, "urlopen", return_value=io.BytesIO(json.dumps(data).encode())) as fetch, \
                patch.object(model_search, "archive_page", side_effect=pages):
            result = await self.post("lookup", {"category": "vae", "path": NAME, "hint": URL + "?token=ignore"})
            self.assertEqual(result["url"], MIRROR)
            fetch.assert_not_called()
            clip, unet, lora = await asyncio.gather(*(self.post("lookup", {"category": key, "path": NAME})
                                                     for key in ("text_encoders", "diffusion_models", "loras")))
            self.assertEqual(clip["source"], "ComfyUI-Manager")
            self.assertEqual(unet["state"], "not_found")
            self.assertEqual(lora["source"], model_search.ARCHIVE + path)
            fetch.assert_called_once()

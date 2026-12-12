from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from backend import download


class DownloadTests(unittest.TestCase):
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
        params = [["https://example.org/model.pt"], {"out": "model.pt"}]
        try:
            with patch.dict("os.environ", {"FLUXDOWN_RPC": f"http://127.0.0.1:{server.server_port}/jsonrpc"}):
                self.assertEqual(download.flux_rpc("aria2.addUri", params), "gid-1")
            self.assertEqual(received[0]["method"], "aria2.addUri")
            self.assertEqual(received[0]["params"], params)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_non_model_download_uses_explicit_destination_and_remote_status(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "workflows" / "example.json"
            url = "https://example.org/files/example.json"
            with patch.object(download, "flux_rpc", side_effect=["job", {"status": "complete"}]) as rpc:
                gid = download.submit(url, target)
                status = download.task_status(gid)
            self.assertTrue(target.parent.is_dir())
            urls, options = rpc.call_args_list[0].args[1]
            self.assertEqual(urls, [url])
            self.assertEqual(Path(options["dir"]) / options["out"], target)
            self.assertEqual(status["state"], "complete")
            self.assertEqual(status["gid"], "job")

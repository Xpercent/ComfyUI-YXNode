from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend import download


class DownloadTests(unittest.TestCase):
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

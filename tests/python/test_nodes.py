"""Exercise the real plugin entry and nodes against only the host API they call."""

import importlib.util
import os
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, call, patch

from aiohttp import web

ROOT = Path(__file__).resolve().parents[2]


class Nodes(unittest.TestCase):
    def setUp(self):
        self.host = Mock()
        self.paths = Mock()
        self.routes = web.RouteTableDef()
        self.block = Mock()
        host_modules = {
            "nodes": self.host,
            "folder_paths": self.paths,
            "server": SimpleNamespace(PromptServer=SimpleNamespace(
                instance=SimpleNamespace(routes=self.routes))),
            "comfy_execution.graph_utils": SimpleNamespace(ExecutionBlocker=self.block),
        }
        spec = importlib.util.spec_from_file_location("yxnode_test", ROOT / "__init__.py")
        self.package = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, host_modules | {spec.name: self.package}):
            spec.loader.exec_module(self.package)
        self.nodes = self.package.NODE_CLASS_MAPPINGS

    def test_node_menu_and_execution_contract(self):
        self.assertEqual(self.nodes.keys(), self.package.NODE_DISPLAY_NAME_MAPPINGS.keys())
        for node in self.nodes.values():
            self.assertTrue(callable(getattr(node, node.FUNCTION)))
            self.assertEqual((node.CATEGORY, node.ESSENTIALS_CATEGORY), ("YXNode", "YXNode"))
            self.assertEqual(len(node.RETURN_NAMES), len(node.RETURN_TYPES))
        self.assertTrue((ROOT / self.package.WEB_DIRECTORY / "js/sidebar.js").is_file())
        self.assertEqual(set(self.nodes), {"UNetCheckpointMixedLoader", "CLIPTextEncodePositiveNegative", "LoadSaveImage"})
        self.assertEqual({(r.method, r.path) for r in self.routes},
                         {("POST", f"/yxnode/models/{action}") for action in ("scan", "lookup", "download", "status", "settings")})

    def test_model_choices_follow_host_and_loader_order(self):
        self.paths.get_filename_list.side_effect = lambda folder: [folder]
        self.host.CLIPLoader.INPUT_TYPES.return_value = {"required": {"type": (["flux"],)}}
        self.host.VAELoader.vae_list.return_value = ["pixel_space"]
        node = self.nodes["UNetCheckpointMixedLoader"]
        fields = node.INPUT_TYPES()["required"]
        self.assertEqual(list(fields), ["unet", "clip", "vae", "type", "checkpoint", "mode"])
        self.assertEqual([fields[key][0] for key in fields if key != "mode"], [
            ["diffusion_models"], ["text_encoders"], ["pixel_space"], ["flux"], ["checkpoints"],
        ])
        self.assertEqual(node.RETURN_TYPES, ("MODEL", "CLIP", "VAE"))

    def test_checkpoint_never_loads_individual_parts(self):
        loader = self.host.CheckpointLoaderSimple.return_value.load_checkpoint
        loader.return_value = ("model", "text", "vae")
        node = self.nodes["UNetCheckpointMixedLoader"]()
        self.assertEqual(node.load_models("u", "c", "v", "type", "ckpt", True), loader.return_value)
        loader.assert_called_once_with("ckpt")
        self.host.UNETLoader.assert_not_called()
        self.host.CLIPLoader.assert_not_called()
        self.host.VAELoader.assert_not_called()

    def test_independent_loading_uses_clip_type_and_no_checkpoint(self):
        unet = self.host.UNETLoader.return_value.load_unet
        clip = self.host.CLIPLoader.return_value.load_clip
        vae = self.host.VAELoader.return_value.load_vae
        unet.return_value, clip.return_value, vae.return_value = (1,), (2,), (3,)
        node = self.nodes["UNetCheckpointMixedLoader"]()
        self.assertEqual(node.load_models("u", "c", "v", "flux", "ckpt", False), (1, 2, 3))
        unet.assert_called_once_with("u", "default")
        clip.assert_called_once_with("c", "flux")
        vae.assert_called_once_with("v")
        self.host.CheckpointLoaderSimple.assert_not_called()

    def test_two_prompts(self):
        encode = self.host.CLIPTextEncode.return_value.encode
        encode.side_effect = [(1,), (2,)]
        node = self.nodes["CLIPTextEncodePositiveNegative"]()
        self.assertEqual(node.encode("clip", "+", "-", False), (1, 2))
        self.assertEqual(encode.call_args_list, [call("clip", "+"), call("clip", "-")])
        self.host.ConditioningZeroOut.assert_not_called()

    def test_zero_out_preserves_positive_and_skips_negative(self):
        encode = self.host.CLIPTextEncode.return_value.encode
        encode.return_value = ("positive",)
        zero = self.host.ConditioningZeroOut.return_value.zero_out
        zero.return_value = ("zeroed",)
        node = self.nodes["CLIPTextEncodePositiveNegative"]()
        self.assertEqual(node.encode("clip", "+", "-", True), ("positive", "zeroed"))
        encode.assert_called_once_with("clip", "+")
        zero.assert_called_once_with("positive")

    def test_image_source_and_real_saved_name(self):
        ui = {"images": [{"subfolder": "batch", "filename": "prefix_00017_.png"}]}
        self.paths.get_output_directory.return_value = "out"
        save = self.host.SaveImage.return_value.save_images
        save.return_value = {"ui": ui}
        load = self.host.LoadImage.return_value.load_image
        load.return_value = ("uploaded", "mask")
        node = self.nodes["LoadSaveImage"]()
        for image in ("connected", None):
            result = node.load_save_image("prefix", "in.png", image, {"a": 1}, {"b": 2})
            expected = image or "uploaded"
            self.assertEqual(result, {
                "ui": ui, "result": (expected, os.path.join("out", "batch", "prefix_00017_.png")),
            })
            save.assert_called_with(expected, "prefix", prompt={"a": 1}, extra_pnginfo={"b": 2})
            if image is not None:
                load.assert_not_called()
        load.assert_called_once_with("in.png")

    def test_no_image_blocks_branch_without_saving(self):
        node = self.nodes["LoadSaveImage"]()
        self.assertIs(node.load_save_image("prefix"), self.block.return_value)
        self.block.assert_called_once_with(None)
        self.host.SaveImage.return_value.save_images.assert_not_called()
        self.host.LoadImage.assert_not_called()

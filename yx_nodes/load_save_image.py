"""Load an uploaded image or save an image connected to the node."""

import os

import folder_paths
import nodes
from comfy_execution.graph_utils import ExecutionBlocker


class LoadSaveImage:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "filename_prefix": (
                    "STRING",
                    {"default": "ComfyUI", "tooltip": "Saved image filename prefix."},
                ),
            },
            "optional": {
                "load_image": ([""],),
                "image": ("IMAGE",),
            },
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"},
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "path")
    FUNCTION = "load_save_image"
    OUTPUT_NODE = True
    CATEGORY = "YXNode"
    ESSENTIALS_CATEGORY = "YXNode"

    @classmethod
    def VALIDATE_INPUTS(cls, load_image="", input_types=None):
        if "image" in (input_types or {}) or not load_image:
            return True
        return nodes.LoadImage.VALIDATE_INPUTS(load_image)

    @classmethod
    def IS_CHANGED(cls, load_image="", image=None, input_types=None, **_kwargs):
        if image is not None or "image" in (input_types or {}):
            return float("nan")
        if not load_image:
            return None
        return nodes.LoadImage.IS_CHANGED(load_image)

    def load_save_image(
        self, filename_prefix, load_image="", image=None, prompt=None, extra_pnginfo=None
    ):
        if image is None:
            if not load_image:
                return ExecutionBlocker(None)

            image = nodes.LoadImage().load_image(load_image)[0]
            relative_path = load_image.replace("\\", "/")
            filename = relative_path.rsplit("/", 1)[-1]
            subfolder = relative_path.rpartition("/")[0]
            return {
                "ui": {
                    "images": [{
                        "filename": filename,
                        "subfolder": subfolder,
                        "type": "input",
                    }],
                },
                "result": (image, folder_paths.get_annotated_filepath(load_image)),
            }

        ui = nodes.SaveImage().save_images(
            image,
            filename_prefix,
            prompt=prompt,
            extra_pnginfo=extra_pnginfo,
        )["ui"]
        saved = ui["images"][0]
        relative_path = os.path.join(saved["subfolder"], saved["filename"])
        output_path = os.path.join(folder_paths.get_output_directory(), relative_path)
        return {"ui": ui, "result": (image, output_path)}

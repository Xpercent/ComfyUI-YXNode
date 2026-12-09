"""Load an image or pass one through, then save and preview it."""

import os

import folder_paths
import nodes
from comfy_execution.graph_utils import ExecutionBlocker


class LoadSaveImage:
    @classmethod
    def INPUT_TYPES(cls):
        input_dir = folder_paths.get_input_directory()
        files = [
            filename
            for filename in os.listdir(input_dir)
            if os.path.isfile(os.path.join(input_dir, filename))
        ]
        files = folder_paths.filter_files_content_types(files, ["image"])
        return {
            "required": {
                "filename_prefix": (
                    "STRING",
                    {"default": "ComfyUI", "tooltip": "Saved image filename prefix."},
                ),
            },
            "optional": {
                "load_image": (["", *sorted(files)], {"image_upload": True}),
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
    def VALIDATE_INPUTS(cls, load_image=""):
        if not load_image:
            return True
        return nodes.LoadImage.VALIDATE_INPUTS(load_image)

    def __init__(self):
        self._saver = nodes.SaveImage()

    def load_save_image(
        self, filename_prefix, load_image="", image=None, prompt=None, extra_pnginfo=None
    ):
        linked_image = image is not None
        if not linked_image:
            if not load_image:
                return ExecutionBlocker(None)
            image = nodes.LoadImage().load_image(load_image)[0]

        ui = self._saver.save_images(
            image,
            filename_prefix,
            prompt=prompt,
            extra_pnginfo=extra_pnginfo,
        )["ui"]
        saved = ui["images"][0]
        relative_path = os.path.join(saved["subfolder"], saved["filename"])
        if linked_image:
            ui["load_image"] = [relative_path.replace(os.sep, "/") + " [output]"]
        return {
            "ui": ui,
            "result": (image, os.path.join(folder_paths.get_output_directory(), relative_path)),
        }

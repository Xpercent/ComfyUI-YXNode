"""Load an image or pass one through, then save and preview it."""

import os

import folder_paths
import nodes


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
                "load_image": (sorted(files), {"image_upload": True}),
            },
            "optional": {"image": ("IMAGE",)},
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"},
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "path")
    FUNCTION = "load_save_image"
    OUTPUT_NODE = True
    CATEGORY = "YXNode"
    ESSENTIALS_CATEGORY = "YXNode"

    def __init__(self):
        self._saver = nodes.SaveImage()

    def load_save_image(
        self, filename_prefix, load_image, image=None, prompt=None, extra_pnginfo=None
    ):
        if image is None:
            image = nodes.LoadImage().load_image(load_image)[0]

        output = self._saver.save_images(
            image,
            filename_prefix,
            prompt=prompt,
            extra_pnginfo=extra_pnginfo,
        )
        saved = output["ui"]["images"][0]
        path = os.path.join(
            folder_paths.get_output_directory(),
            saved["subfolder"],
            saved["filename"],
        )
        return {
            "ui": output["ui"],
            "result": (image, path),
        }

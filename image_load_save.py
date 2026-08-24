from __future__ import annotations

import hashlib
import json
import os

import numpy as np
import torch
from PIL import Image, ImageOps, ImageSequence
from PIL.PngImagePlugin import PngInfo

import comfy.model_management
import folder_paths
import node_helpers
from comfy.cli_args import args
from comfy_api.latest import InputImpl
from server import PromptServer


IMAGE_PATH_UPDATED = "yxnode.load-save-image.path-updated"
PATH_ANNOTATIONS = {"input", "output", "temp"}


def _annotation(path_value: str) -> tuple[str, str | None]:
    value = str(path_value or "").strip()
    for source_type in PATH_ANNOTATIONS:
        suffix = f" [{source_type}]"
        if value.lower().endswith(suffix):
            return value[: -len(suffix)].strip(), source_type
    return value, None


def _source_directories() -> tuple[tuple[str, str], ...]:
    return (
        (folder_paths.get_input_directory(), "input"),
        (folder_paths.get_output_directory(), "output"),
        (folder_paths.get_temp_directory(), "temp"),
    )


def _path_details(path_value: str) -> tuple[str, str, dict | None]:
    """Resolve a path and retain enough information for ComfyUI's /view route."""
    raw_path, annotation = _annotation(path_value)
    if not raw_path:
        raise ValueError("Image path cannot be empty when no image is connected.")

    if os.path.isabs(raw_path):
        image_path = os.path.abspath(raw_path)
        for base_dir, source_type in _source_directories():
            if folder_paths.is_within_directory(base_dir, image_path):
                relative = os.path.relpath(image_path, base_dir).replace(os.sep, "/")
                subfolder = os.path.dirname(relative).replace("\\", "/")
                normalized = f"{relative} [{source_type}]"
                return image_path, normalized, {
                    "filename": os.path.basename(relative),
                    "subfolder": subfolder,
                    "type": source_type,
                }
        return image_path, image_path, None

    if annotation is not None:
        annotated_path = f"{raw_path} [{annotation}]"
        image_path = folder_paths.get_annotated_filepath(annotated_path)
        relative = raw_path.replace("\\", "/")
        return image_path, f"{relative} [{annotation}]", {
            "filename": os.path.basename(relative),
            "subfolder": os.path.dirname(relative).replace("\\", "/"),
            "type": annotation,
        }

    # Official LoadImage treats an unannotated value as input. The fallback to
    # output/temp keeps workflows made with earlier YXNode releases loadable.
    for base_dir, source_type in _source_directories():
        image_path = folder_paths.get_annotated_filepath(raw_path, base_dir)
        if os.path.isfile(image_path):
            relative = raw_path.replace("\\", "/")
            return image_path, f"{relative} [{source_type}]", {
                "filename": os.path.basename(relative),
                "subfolder": os.path.dirname(relative).replace("\\", "/"),
                "type": source_type,
            }

    image_path = folder_paths.get_annotated_filepath(raw_path)
    relative = raw_path.replace("\\", "/")
    return image_path, f"{relative} [input]", {
        "filename": os.path.basename(relative),
        "subfolder": os.path.dirname(relative).replace("\\", "/"),
        "type": "input",
    }


class _OfficialSaveImage:
    """SaveImage ported from ComfyUI nodes.py at dec5d945."""

    def __init__(self):
        self.output_dir = folder_paths.get_output_directory()
        self.type = "output"
        self.prefix_append = ""
        self.compress_level = 4

    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "The images to save."}),
                "filename_prefix": ("STRING", {
                    "default": "ComfyUI",
                    "tooltip": "The prefix for the file to save. This may include formatting information such as %date:yyyy-MM-dd% or %Empty Latent Image.width% to include values from nodes."
                })
            },
            "hidden": {
                "prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("images",)
    FUNCTION = "save_images"

    OUTPUT_NODE = True

    CATEGORY = "image"
    ESSENTIALS_CATEGORY = "Basics"
    DESCRIPTION = "Saves the input images to your ComfyUI output directory."
    SEARCH_ALIASES = ["save", "save image", "export image", "output image", "write image", "download"]

    def save_images(self, images, filename_prefix="ComfyUI", prompt=None, extra_pnginfo=None):
        filename_prefix += self.prefix_append
        full_output_folder, filename, counter, subfolder, filename_prefix = folder_paths.get_save_image_path(filename_prefix, self.output_dir, images[0].shape[1], images[0].shape[0])
        results = list()
        for (batch_number, image) in enumerate(images):
            i = 255. * image.cpu().numpy()
            img = Image.fromarray(np.clip(i, 0, 255).astype(np.uint8))
            metadata = None
            if not args.disable_metadata:
                metadata = PngInfo()
                if prompt is not None:
                    metadata.add_text("prompt", json.dumps(prompt))
                if extra_pnginfo is not None:
                    for x in extra_pnginfo:
                        metadata.add_text(x, json.dumps(extra_pnginfo[x]))

            filename_with_batch_num = filename.replace("%batch_num%", str(batch_number))
            file = f"{filename_with_batch_num}_{counter:05}_.png"
            img.save(os.path.join(full_output_folder, file), pnginfo=metadata, compress_level=self.compress_level)
            results.append({
                "filename": file,
                "subfolder": subfolder,
                "type": self.type
            })
            counter += 1

        return { "ui": { "images": results }, "result" : (images,) }


class _OfficialLoadImage:
    """LoadImage ported from ComfyUI nodes.py at dec5d945."""

    @classmethod
    def INPUT_TYPES(s):
        input_dir = folder_paths.get_input_directory()
        files = [f for f in os.listdir(input_dir) if os.path.isfile(os.path.join(input_dir, f))]
        files = folder_paths.filter_files_content_types(files, ["image"])
        return {"required":
                    {"image": (sorted(files), {"image_upload": True})},
                }

    CATEGORY = "image"
    ESSENTIALS_CATEGORY = "Basics"
    SEARCH_ALIASES = ["load image", "open image", "import image", "image input", "upload image", "read image", "image loader"]

    RETURN_TYPES = ("IMAGE", "MASK")
    FUNCTION = "load_image"

    def load_image(self, image):
        # The combined node resolves input/output/absolute paths before entering
        # the otherwise unchanged official decoder below.
        image_path = image if os.path.isabs(image) else folder_paths.get_annotated_filepath(image)

        dtype = comfy.model_management.intermediate_dtype()
        device = comfy.model_management.intermediate_device()

        components = InputImpl.VideoFromFile(image_path).get_components()
        if components.images.shape[0] > 0:
            return (components.images.to(device=device, dtype=dtype), (1.0 - components.alpha[..., -1]).to(device=device, dtype=dtype) if components.alpha is not None else torch.zeros((components.images.shape[0], 64, 64), dtype=dtype, device=device))

        # This code is left here to handle animated webp which pyav does not support loading
        img = node_helpers.pillow(Image.open, image_path)

        output_images = []
        output_masks = []
        w, h = None, None

        for i in ImageSequence.Iterator(img):
            i = node_helpers.pillow(ImageOps.exif_transpose, i)

            image = i.convert("RGB")

            if len(output_images) == 0:
                w = image.size[0]
                h = image.size[1]

            if image.size[0] != w or image.size[1] != h:
                continue

            image = np.array(image).astype(np.float32) / 255.0
            image = torch.from_numpy(image)[None,]
            if 'A' in i.getbands():
                mask = np.array(i.getchannel('A')).astype(np.float32) / 255.0
                mask = 1. - torch.from_numpy(mask)
            else:
                mask = torch.zeros((64, 64), dtype=torch.float32, device="cpu")
            output_images.append(image.to(dtype=dtype))
            output_masks.append(mask.unsqueeze(0).to(dtype=dtype))

        output_image = torch.cat(output_images, dim=0)
        output_mask = torch.cat(output_masks, dim=0)

        return (output_image.to(device=device, dtype=dtype), output_mask.to(device=device, dtype=dtype))

    @classmethod
    def IS_CHANGED(s, image):
        image_path = image if os.path.isabs(image) else folder_paths.get_annotated_filepath(image)
        m = hashlib.sha256()
        with open(image_path, 'rb') as f:
            m.update(f.read())
        return m.digest().hex()

    @classmethod
    def VALIDATE_INPUTS(s, image):
        if os.path.isabs(image):
            return os.path.isfile(image) or "Invalid image file: {}".format(image)
        if not folder_paths.exists_annotated_filepath(image):
            return "Invalid image file: {}".format(image)

        return True


class LoadSaveImage(_OfficialSaveImage, _OfficialLoadImage):
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "filename_prefix": (
                    "STRING",
                    {
                        "default": "ComfyUI",
                        "tooltip": "The prefix for the file to save. This may include formatting information such as %date:yyyy-MM-dd% or %Empty Latent Image.width% to include values from nodes.",
                    },
                ),
                "load_path": ("STRING", {"default": "", "multiline": False}),
            },
            "optional": {"image": ("IMAGE",)},
            "hidden": {
                "prompt": "PROMPT",
                "extra_pnginfo": "EXTRA_PNGINFO",
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "load_path")
    FUNCTION = "load_save"
    OUTPUT_NODE = True
    CATEGORY = "YXNode/image"
    DESCRIPTION = "Saves a connected image with the official SaveImage behavior, or loads load_path with the official LoadImage behavior."

    @staticmethod
    def _send_path_update(unique_id, path, preview):
        if unique_id is None:
            return
        PromptServer.instance.send_sync(
            IMAGE_PATH_UPDATED,
            {"node_id": str(unique_id), "path": path, "preview": preview},
        )

    def load_save(
        self,
        filename_prefix="ComfyUI",
        load_path="",
        image=None,
        prompt=None,
        extra_pnginfo=None,
        unique_id=None,
    ):
        if image is not None:
            saved = _OfficialSaveImage.save_images(
                self, image, filename_prefix, prompt, extra_pnginfo
            )
            images = saved["result"][0]
            results = saved["ui"]["images"]
            preview = results[-1] if results else None
            relative_path = (
                f"{preview['subfolder']}/{preview['filename']}"
                if preview and preview["subfolder"]
                else preview["filename"]
            )
            actual_path = f"{relative_path.replace(os.sep, '/')} [output]"
            self._send_path_update(unique_id, actual_path, preview)
            return {
                "ui": {"images": results, "load_path": [actual_path]},
                "result": (images, actual_path),
            }

        image_path, actual_path, preview = _path_details(load_path)
        if not os.path.isfile(image_path):
            raise ValueError(f"Invalid image file: {load_path}")
        loaded_image, _mask = _OfficialLoadImage.load_image(self, image_path)
        self._send_path_update(unique_id, actual_path, preview)
        return {
            "ui": {
                "images": [preview] if preview is not None else [],
                "load_path": [actual_path],
            },
            "result": (loaded_image, actual_path),
        }

    @classmethod
    def IS_CHANGED(cls, filename_prefix="ComfyUI", load_path="", image=None, **_kwargs):
        if image is not None:
            return float("nan")
        image_path, _, _ = _path_details(load_path)
        m = hashlib.sha256()
        with open(image_path, "rb") as f:
            m.update(f.read())
        return m.digest().hex()

    @classmethod
    def VALIDATE_INPUTS(
        cls,
        filename_prefix="ComfyUI",
        load_path=None,
        image=None,
        input_types=None,
        **_kwargs,
    ):
        linked_inputs = input_types or {}
        if image is not None or "image" in linked_inputs:
            return True

        # Linked values are unavailable during prompt validation. Their STRING
        # type and upstream node are validated separately by ComfyUI.
        if "load_path" in linked_inputs:
            return True

        try:
            image_path, _, _ = _path_details(load_path)
        except (TypeError, ValueError) as error:
            return str(error)

        if not os.path.isfile(image_path):
            return f"Invalid image file: {load_path}"
        return True

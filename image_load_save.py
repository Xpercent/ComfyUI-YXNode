from __future__ import annotations

import os
import re

import numpy as np
import torch
from PIL import Image, ImageSequence

import folder_paths
from server import PromptServer


IMAGE_PATH_UPDATED = "yxnode.load-save-image.path-updated"
IMAGE_EXTENSIONS = ["png", "jpg", "webp"]
ANNOTATION_PATTERN = re.compile(r"\s*\[(?:input|output|temp)\]", re.IGNORECASE)


def canonical_path(path_value: str, annotation: str | None = None) -> str:
    value = str(path_value or "").strip()
    value = ANNOTATION_PATTERN.sub("", value).strip()
    if annotation:
        value = f"{value} [{annotation}]"
    return value


def _as_path(path_value: str) -> str:
    path_value = canonical_path(path_value)
    if not path_value:
        raise ValueError("加载图像路径不能为空。")

    # Annotated paths use ComfyUI's input/output directories and retain portability.
    if path_value.endswith(("[input]", "[output]", "[temp]")):
        return folder_paths.get_annotated_filepath(path_value)

    # Absolute paths are useful for manually edited paths. They remain local-only.
    if os.path.isabs(path_value):
        return os.path.abspath(path_value)
    return folder_paths.get_annotated_filepath(path_value)


def _load_image(path_value: str) -> torch.Tensor:
    image_path = _as_path(path_value)
    if not os.path.isfile(image_path):
        raise ValueError(f"找不到图像文件：{path_value}")

    output_images = []
    width = height = None
    with Image.open(image_path) as source:
        for frame in ImageSequence.Iterator(source):
            frame = frame.convert("RGB")
            if width is None:
                width, height = frame.size
            if frame.size != (width, height):
                continue
            array = np.asarray(frame).astype(np.float32) / 255.0
            output_images.append(torch.from_numpy(array)[None,])

    if not output_images:
        raise ValueError(f"图像文件没有可用帧：{path_value}")
    image = torch.cat(output_images, dim=0)
    return image.to(
        device="cpu",
        dtype=torch.float32,
    )


def _save_images(images: torch.Tensor, filename_prefix: str, extension: str) -> str:
    extension = extension.lower().lstrip(".")
    if extension not in IMAGE_EXTENSIONS:
        raise ValueError(f"不支持的图像后缀：{extension}")
    filename_prefix = str(filename_prefix or "YXNode").strip() or "YXNode"
    output_dir = folder_paths.get_output_directory()
    height, width = images.shape[1], images.shape[2]
    full_folder, filename, counter, subfolder, _ = folder_paths.get_save_image_path(
        filename_prefix,
        output_dir,
        width,
        height,
    )

    last_path = None
    for batch_number, image in enumerate(images):
        array = (255.0 * image.cpu().numpy()).clip(0, 255).astype(np.uint8)
        pil_image = Image.fromarray(array, mode="RGB")
        base_name = filename.replace("%batch_num%", str(batch_number))
        file_name = f"{base_name}_{counter:05}_.{extension}"
        file_path = os.path.join(full_folder, file_name)
        save_kwargs = {}
        if extension == "jpg":
            save_kwargs["quality"] = 95
        elif extension == "png":
            save_kwargs["compress_level"] = 4
        pil_image.save(file_path, **save_kwargs)
        last_path = f"{subfolder}/{file_name}" if subfolder else file_name
        counter += 1

    return canonical_path(last_path, "output")


class LoadSaveImage:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "filename_prefix": (
                    "STRING",
                    {"default": "YXNode", "multiline": False},
                ),
                "extension": (IMAGE_EXTENSIONS, {"default": "png"}),
                "load_path": (
                    "STRING",
                    {"default": "", "multiline": False},
                ),
            },
            "optional": {
                "image": ("IMAGE", {"forceInput": True}),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    OUTPUT_NODE = True
    FUNCTION = "load_save"
    CATEGORY = "YXNode/image"
    DESCRIPTION = "Saves an incoming image and loads it back, or loads the editable image path when no image is connected."

    def load_save(
        self,
        filename_prefix="YXNode",
        extension="png",
        load_path="",
        image=None,
        unique_id=None,
    ):
        if image is not None:
            updated_path = _save_images(image, filename_prefix, extension)
            if unique_id is not None:
                PromptServer.instance.send_sync(
                    IMAGE_PATH_UPDATED,
                    {"node_id": str(unique_id), "path": updated_path},
                )
            return (image,)

        return (_load_image(load_path),)

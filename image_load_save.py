from __future__ import annotations

import os

import numpy as np
import torch
from PIL import Image, ImageSequence

import folder_paths
from server import PromptServer


IMAGE_PATH_UPDATED = "yxnode.load-save-image.path-updated"
IMAGE_EXTENSIONS = ["png", "jpg", "webp"]
def _as_path(path_value: str) -> tuple[str, str, str, str]:
    path_value = str(path_value or "").strip()
    if not path_value:
        raise ValueError("加载图像路径不能为空。")

    if path_value.endswith(("[input]", "[output]", "[temp]")):
        name, base_dir = folder_paths.annotated_filepath(path_value)
        source_type = path_value.rsplit("[", 1)[1][:-1]
        subfolder = os.path.dirname(name).replace("\\", "/")
        return folder_paths.get_annotated_filepath(path_value), os.path.basename(name), subfolder, source_type

    if os.path.isabs(path_value):
        return os.path.abspath(path_value), os.path.basename(path_value), "", ""

    # Plain paths match the way official LoadImage stores its image widget value.
    candidates = (
        (folder_paths.get_output_directory(), "output"),
        (folder_paths.get_input_directory(), "input"),
        (folder_paths.get_temp_directory(), "temp"),
    )
    for base_dir, source_type in candidates:
        candidate = os.path.abspath(os.path.join(base_dir, path_value))
        if folder_paths.is_within_directory(base_dir, candidate) and os.path.isfile(candidate):
            relative = os.path.relpath(candidate, base_dir).replace(os.sep, "/")
            subfolder = os.path.dirname(relative).replace("\\", "/")
            return candidate, os.path.basename(relative), subfolder, source_type
    return folder_paths.get_annotated_filepath(path_value), os.path.basename(path_value), "", "input"


def _load_image(path_value: str) -> torch.Tensor:
    image_path, _, _, _ = _as_path(path_value)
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

    saved_images = []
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
        relative_name = f"{subfolder}/{file_name}" if subfolder else file_name
        saved_images.append({"filename": file_name, "subfolder": subfolder, "type": "output"})
        last_path = relative_name
        counter += 1

    return last_path, saved_images


def _image_ui(path_value: str) -> list[dict]:
    _, filename, subfolder, source_type = _as_path(path_value)
    return [{"filename": filename, "subfolder": subfolder, "type": source_type or "input"}]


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
                    {"default": "", "multiline": False, "image_upload": True},
                ),
            },
            "optional": {
                "image": ("IMAGE", {"forceInput": True}),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "load_path")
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
            updated_path, saved_images = _save_images(image, filename_prefix, extension)
            if unique_id is not None:
                PromptServer.instance.send_sync(
                    IMAGE_PATH_UPDATED,
                    {"node_id": str(unique_id), "path": updated_path},
                )
            return {"ui": {"images": saved_images}, "result": (image, updated_path)}

        loaded_image = _load_image(load_path)
        if unique_id is not None:
            PromptServer.instance.send_sync(
                IMAGE_PATH_UPDATED,
                {"node_id": str(unique_id), "path": load_path},
            )
        return {
            "ui": {"images": _image_ui(load_path)},
            "result": (loaded_image, load_path),
        }

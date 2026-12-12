"""Resolve model references only inside registered ComfyUI model roots."""

from pathlib import Path
import re

CATEGORIES = (
    "diffusion_models", "checkpoints", "text_encoders", "vae", "loras", "upscale_models",
    "controlnet", "clip_vision", "style_models", "embeddings", "gligen", "vae_approx",
    "latent_upscale_models", "audio_encoders", "model_patches", "hypernetworks", "ipadapter",
    "photomaker", "detection", "background_removal", "frame_interpolation", "geometry_estimation",
    "optical_flow", "unet_gguf", "clip_gguf", "onnx",
)
EXTENSIONS = {".safetensors", ".ckpt", ".pt", ".pth", ".bin", ".sft", ".onnx", ".gguf"}


def directories(folder_paths):
    result = {}
    for category in CATEGORIES:
        if category not in folder_paths.folder_names_and_paths:
            continue
        roots = dict.fromkeys(str(Path(p).resolve()) for p in folder_paths.get_folder_paths(category) if p)
        if roots:
            result[category] = list(roots)
    return result


def reference(value):
    if not isinstance(value, str):
        raise ValueError("模型路径必须是字符串")
    path = value.replace("\\", "/")
    parts = path.split("/")
    if any(not part or part.endswith((".", " ")) or re.search(r'[<>:"|?*\x00-\x1f]', part)
           or re.fullmatch(r"(?i:con|prn|aux|nul|(?:com|lpt)[1-9¹²³])", part.split(".")[0].rstrip())
           for part in parts):
        raise ValueError("模型路径必须是目录内的相对路径")
    if Path(parts[-1]).suffix.lower() not in EXTENSIONS:
        raise ValueError("不支持的模型文件扩展名")
    return path


def target(root, path):
    file = Path(root) / path
    if not file.resolve().is_relative_to(root) or file.is_symlink() or Path(f"{file}.aria2").is_symlink():
        raise ValueError("模型保存路径越界或为符号链接")
    return file


def installed(roots, path):
    for root in roots:
        file = Path(root) / path
        if file.is_file() and not Path(f"{file}.aria2").exists():
            return True
    return False

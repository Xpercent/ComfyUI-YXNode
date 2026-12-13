"""Resolve model references only inside registered ComfyUI model roots."""

import json
from pathlib import Path
import re
import tempfile

CONFIG_PATH = Path(__file__).resolve().parents[1] / "config.json"
DIRECTORIES_KEY = "model_download_directories"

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


def defaults(folders, *, category=None, root=None):
    try:
        config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        config = {}
    if not isinstance(config, dict) or not isinstance(config.get(DIRECTORIES_KEY, {}), dict):
        raise ValueError(f"config.json 和 {DIRECTORIES_KEY} 必须是 JSON 对象")
    saved = config.get(DIRECTORIES_KEY, {})
    selected = {key: saved[key] if saved.get(key) in roots else roots[0] for key, roots in folders.items()}
    if category is None:
        return selected
    if root not in folders[category]:
        raise ValueError("请选择该类型已注册的目录")
    selected[category] = root
    config[DIRECTORIES_KEY] = saved | selected
    stream = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=CONFIG_PATH.parent, delete=False)
    temp = Path(stream.name)
    try:
        with stream:
            json.dump(config, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        temp.replace(CONFIG_PATH)
    finally:
        temp.unlink(missing_ok=True)
    return selected


LORA_EXTENSIONS = (".safetensors", ".ckpt", ".pt", ".bin")


def reference(value, *, allow_extensionless=False):
    if not isinstance(value, str):
        raise ValueError("模型路径必须是字符串")
    path = value.replace("\\", "/")
    parts = path.split("/")
    if any(not part or part.endswith((".", " ")) or re.search(r'[<>:"|?*\x00-\x1f]', part)
           or re.fullmatch(r"(?i:con|prn|aux|nul|(?:com|lpt)[1-9¹²³])", part.split(".")[0].rstrip())
           for part in parts):
        raise ValueError("模型路径必须是目录内的相对路径")
    if not allow_extensionless and Path(parts[-1]).suffix.lower() not in EXTENSIONS:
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


def installed_lora_name(roots, name):
    return any(installed(roots, name + extension) for extension in LORA_EXTENSIONS)


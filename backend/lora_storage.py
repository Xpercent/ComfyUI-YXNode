"""Workflow references, registered roots and persistent directory preference."""

import json
import re
import tempfile
from pathlib import Path

MODEL_EXTENSIONS = {".safetensors", ".sft", ".pt", ".pth", ".bin", ".ckpt", ".gguf"}
CONFIG_PATH = Path(__file__).resolve().parents[1] / "config.json"
DIRECTORY_KEY = "lora_download_directory"


def model_reference(value):
    if not isinstance(value, str):
        raise ValueError("LoRA 路径必须是字符串")
    reference = value.replace("\\", "/")
    parts = reference.split("/")
    if any(not part or part in {".", ".."} or re.search(r'[<>:"|?*\x00-\x1f]', part)
           or re.fullmatch(r"(?i:con|prn|aux|nul|(?:com|lpt)[1-9])", part.split(".")[0].rstrip())
           or part.endswith((".", " ")) for part in parts):
        raise ValueError("LoRA 路径必须是模型目录内的相对路径")
    if Path(parts[-1]).suffix.lower() not in MODEL_EXTENSIONS:
        raise ValueError("不支持的 LoRA 文件扩展名")
    return reference


def registered_lora_directories(folder_paths):
    roots = (Path(root).resolve() for root in folder_paths.get_folder_paths("loras") if root)
    return [str(root) for root in dict.fromkeys(roots)]


def read_config():
    try:
        with CONFIG_PATH.open(encoding="utf-8") as stream:
            config = json.load(stream)
    except FileNotFoundError:
        return {}
    if not isinstance(config, dict):
        raise ValueError("config.json 必须是 JSON 对象")
    return config


def save_directory(directory):
    config = read_config()
    config[DIRECTORY_KEY] = directory
    stream = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=CONFIG_PATH.parent, delete=False)
    temp = Path(stream.name)
    try:
        with stream:
            json.dump(config, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        temp.replace(CONFIG_PATH)
    finally:
        temp.unlink(missing_ok=True)


def selected_directory(roots):
    saved = read_config().get(DIRECTORY_KEY)
    return saved if saved in roots else next(iter(roots), None)


def validate_directory(directory, roots):
    if not isinstance(directory, str) or directory not in roots:
        raise ValueError("请选择 ComfyUI 已注册的 LoRA 目录")
    return directory


def download_target(reference, root):
    root = Path(root)
    target = root.joinpath(*model_reference(reference).split("/"))
    if not target.resolve().is_relative_to(root) or Path(f"{target}.aria2").is_symlink():
        raise ValueError("LoRA 保存路径超出模型目录")
    return target



def local_file(reference, roots):
    # A partial file in a higher-priority root must not hide a complete copy.
    for root in roots:
        path = Path(root) / reference
        if path.is_file() and not Path(f"{path}.aria2").exists():
            return path
    return None

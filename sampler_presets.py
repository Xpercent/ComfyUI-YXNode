from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

import comfy.samplers
from aiohttp import web
from server import PromptServer

try:
    import folder_paths
except ImportError:  # Allows the store to be tested outside ComfyUI.
    folder_paths = None


API_PREFIX = "/yxnode/sampler-presets"
SEED_BEHAVIORS = {"fixed", "increment", "decrement", "randomize"}
_LOCK = threading.RLock()
_REGISTERED = False


class PresetError(ValueError):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _storage_path() -> Path:
    if folder_paths is not None and hasattr(folder_paths, "get_user_directory"):
        return Path(folder_paths.get_user_directory()) / "yxnode" / "sampler_presets.json"
    return Path(__file__).parent / "data" / "sampler_presets.json"


def _read_presets() -> list[dict]:
    path = _storage_path()
    if not path.exists():
        return []
    try:
        content = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise PresetError(f"无法读取预设文件：{error}", 500) from error
    if not isinstance(content, list):
        raise PresetError("预设文件格式无效。", 500)
    return content


def _write_presets(presets: list[dict]) -> None:
    path = _storage_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(f".{os.getpid()}.tmp")
    try:
        temporary.write_text(
            json.dumps(presets, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        os.replace(temporary, path)
    except OSError as error:
        temporary.unlink(missing_ok=True)
        raise PresetError(f"无法保存预设：{error}", 500) from error


def _number(value, field: str, minimum: float, maximum: float, integer=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise PresetError(f"参数 {field} 必须是数字。")
    if value < minimum or value > maximum:
        raise PresetError(f"参数 {field} 超出允许范围。")
    if integer and not isinstance(value, int):
        raise PresetError(f"参数 {field} 必须是整数。")
    return value


def _validate_payload(body: dict) -> dict:
    if not isinstance(body, dict):
        raise PresetError("请求内容必须是对象。")
    name = str(body.get("name", "")).strip()
    note = str(body.get("note", "")).strip()
    params = body.get("params")
    if not name:
        raise PresetError("预设名称不能为空。")
    if len(name) > 80 or len(note) > 500:
        raise PresetError("名称或备注过长。")
    if not isinstance(params, dict):
        raise PresetError("缺少采样参数。")

    sampler_name = params.get("sampler_name")
    scheduler = params.get("scheduler")
    behavior = params.get("control_after_generate", "fixed")
    if sampler_name not in comfy.samplers.KSampler.SAMPLERS:
        raise PresetError("采样器名称无效。")
    if scheduler not in comfy.samplers.KSampler.SCHEDULERS:
        raise PresetError("调度器无效。")
    if behavior not in SEED_BEHAVIORS:
        raise PresetError("生成后控制选项无效。")

    return {
        "name": name,
        "note": note,
        "params": {
            "seed": _number(params.get("seed"), "seed", 0, 0xFFFFFFFFFFFFFFFF, True),
            "control_after_generate": behavior,
            "steps": _number(params.get("steps"), "steps", 1, 10000, True),
            "cfg": _number(params.get("cfg"), "cfg", 0.0, 100.0),
            "sampler_name": sampler_name,
            "scheduler": scheduler,
            "denoise": _number(params.get("denoise"), "denoise", 0.0, 1.0),
        },
    }


async def _body(request: web.Request) -> dict:
    try:
        body = await request.json()
    except (ValueError, TypeError, json.JSONDecodeError):
        raise PresetError("请求不是有效的 JSON。") from None
    return _validate_payload(body)


def _response_error(error: PresetError) -> web.Response:
    return web.json_response({"error": str(error)}, status=error.status)


async def list_presets(_request: web.Request) -> web.Response:
    try:
        with _LOCK:
            return web.json_response({"presets": _read_presets()})
    except PresetError as error:
        return _response_error(error)


async def create_preset(request: web.Request) -> web.Response:
    try:
        data = await _body(request)
        now = datetime.now(timezone.utc).isoformat()
        preset = {"id": uuid.uuid4().hex, **data, "created_at": now, "updated_at": now}
        with _LOCK:
            presets = _read_presets()
            presets.append(preset)
            _write_presets(presets)
        return web.json_response({"preset": preset}, status=201)
    except PresetError as error:
        return _response_error(error)


async def update_preset(request: web.Request) -> web.Response:
    try:
        preset_id = request.match_info["preset_id"]
        data = await _body(request)
        with _LOCK:
            presets = _read_presets()
            for index, preset in enumerate(presets):
                if preset.get("id") == preset_id:
                    updated = {
                        **preset,
                        **data,
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                    presets[index] = updated
                    _write_presets(presets)
                    return web.json_response({"preset": updated})
        raise PresetError("未找到该预设。", 404)
    except PresetError as error:
        return _response_error(error)


async def delete_preset(request: web.Request) -> web.Response:
    try:
        preset_id = request.match_info["preset_id"]
        with _LOCK:
            presets = _read_presets()
            filtered = [preset for preset in presets if preset.get("id") != preset_id]
            if len(filtered) == len(presets):
                raise PresetError("未找到该预设。", 404)
            _write_presets(filtered)
        return web.json_response({"deleted": preset_id})
    except PresetError as error:
        return _response_error(error)


def register_routes() -> None:
    global _REGISTERED
    if _REGISTERED:
        return
    routes = PromptServer.instance.routes
    routes.get(API_PREFIX)(list_presets)
    routes.post(API_PREFIX)(create_preset)
    routes.put(f"{API_PREFIX}/{{preset_id}}")(update_preset)
    routes.delete(f"{API_PREFIX}/{{preset_id}}")(delete_preset)
    _REGISTERED = True

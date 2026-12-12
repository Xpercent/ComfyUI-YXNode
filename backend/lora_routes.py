"""aiohttp endpoints. A route table owns its own searches and downloads."""

import asyncio
import json

from aiohttp import web

from .lora_tasks import Downloads, SERVICE_ERRORS
from .lora_search import Search
from .lora_storage import (
    model_reference, registered_lora_directories, save_directory,
    selected_directory, validate_directory,
)


async def json_body(request):
    try:
        body = await request.json()
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise web.HTTPBadRequest(text="请求必须是 JSON") from None
    if not isinstance(body, dict):
        raise web.HTTPBadRequest(text="请求必须是 JSON 对象")
    return body


def references(body):
    names = body.get("names")
    if not isinstance(names, list):
        raise ValueError("names 必须是 LoRA 路径数组")
    return list(dict.fromkeys(model_reference(name) for name in names))


def register_routes(routes):
    import folder_paths

    search = Search()
    downloads = Downloads(search)
    settings_lock = asyncio.Lock()

    @routes.get("/yxnode/loras/settings")
    async def get_lora_settings(request):
        try:
            roots = registered_lora_directories(folder_paths)
            directory = await asyncio.to_thread(selected_directory, roots)
            return web.json_response({"directories": roots, "directory": directory})
        except (OSError, ValueError) as error:
            return web.json_response({"error": f"无法读取 LoRA 下载设置：{error}"}, status=500)

    @routes.post("/yxnode/loras/settings")
    async def set_lora_settings(request):
        body = await json_body(request)
        async with settings_lock:
            try:
                roots = registered_lora_directories(folder_paths)
                directory = validate_directory(body.get("directory"), roots)
            except ValueError as error:
                return web.json_response({"error": str(error)}, status=400)
            try:
                await asyncio.to_thread(save_directory, directory)
            except (OSError, ValueError) as error:
                return web.json_response({"error": f"无法保存 LoRA 下载设置：{error}"}, status=500)
        return web.json_response({"directories": roots, "directory": directory})

    @routes.post("/yxnode/loras/scan")
    async def scan_loras(request):
        body = await json_body(request)
        try:
            names = references(body)
            files = []
            roots = registered_lora_directories(folder_paths)
            for reference in names:
                if downloads.missing(reference, roots):
                    files.append({"path": reference, "name": reference.rsplit("/", 1)[-1], "state": "pending"})
            return web.json_response({"items": files})
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)

    @routes.post("/yxnode/loras/lookup")
    async def lookup_lora(request):
        body = await json_body(request)
        try:
            reference = model_reference(body.get("name"))
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        try:
            result = await search.lookup(reference.rsplit("/", 1)[-1])
            task = downloads.snapshot(reference, registered_lora_directories(folder_paths))
            return web.json_response({"path": reference, **result, "task": task})
        except SERVICE_ERRORS as error:
            return web.json_response({"error": f"查询归档站失败：{error}"}, status=502)

    @routes.post("/yxnode/loras/download")
    async def download_loras(request):
        body = await json_body(request)
        try:
            names = references(body)
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        try:
            roots = registered_lora_directories(folder_paths)
            if not roots:
                raise ValueError("ComfyUI 未配置 LoRA 目录")
            directory = validate_directory(body["directory"], roots) if "directory" in body else None
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        if directory is None:
            try:
                directory = await asyncio.to_thread(selected_directory, roots)
            except (OSError, ValueError) as error:
                return web.json_response({"error": f"无法读取 LoRA 下载设置：{error}"}, status=500)
        results = [await downloads.submit(name, roots, directory) for name in names]
        return web.json_response({"items": results})

    @routes.post("/yxnode/loras/status")
    async def lora_status(request):
        body = await json_body(request)
        try:
            names = references(body)
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        roots = registered_lora_directories(folder_paths)
        items = await asyncio.gather(*(downloads.status(name, roots) for name in names))
        return web.json_response({"items": [item for item in items if item is not None]})

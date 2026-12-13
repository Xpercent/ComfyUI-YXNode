"""Model download endpoints for ComfyUI's confirmed missing candidates."""

import asyncio
from pathlib import Path

from aiohttp import web

from .model_search import Search, mirror
from .model_storage import (
    EXTENSIONS, defaults, directories, installed, installed_lora_name, reference,
)
from .model_tasks import Downloads, ERRORS


async def body(request):
    try:
        data = await request.json()
    except ValueError:
        raise web.HTTPBadRequest(text="请求必须是 JSON") from None
    if not isinstance(data, dict):
        raise web.HTTPBadRequest(text="请求必须是 JSON 对象")
    return data


async def items(request):
    values = (await body(request)).get("items")
    if not isinstance(values, list) or not all(isinstance(item, dict) for item in values):
        raise web.HTTPBadRequest(text="items 必须是模型对象数组")
    return values


def model_key(item, folders, *, allow_extensionless=False):
    category = item.get("category")
    if not isinstance(category, str) or category not in folders:
        raise ValueError("请选择已注册的模型类型")
    return category, reference(item.get("path"), allow_extensionless=allow_extensionless)


def register_routes(routes):
    import folder_paths

    search = Search()
    downloads = Downloads()
    settings_lock = asyncio.Lock()

    async def preferences(folders, **change):
        try:
            async with settings_lock:
                return await asyncio.to_thread(defaults, folders, **change)
        except (OSError, ValueError) as error:
            raise web.HTTPInternalServerError(text=f"无法读写模型下载设置：{error}") from None

    @routes.post("/yxnode/models/settings")
    async def settings(request):
        data = await body(request)
        folders = directories(folder_paths)
        category, root = data.get("category"), data.get("root")
        if not isinstance(category, str) or root not in folders.get(category, ()):
            raise web.HTTPBadRequest(text="请选择该模型类型已注册的目录")
        selected = await preferences(folders, category=category, root=root)
        return web.json_response({"directories": folders, "defaults": selected})

    @routes.post("/yxnode/models/scan")
    async def scan(request):
        folders = directories(folder_paths)
        missing = {}
        invalid = []
        for item in await items(request):
            category = item.get("category")
            if not isinstance(category, str) or category not in folders:
                category = None
            manager_name = item.get("managerName") is True and category == "loras"
            try:
                path = reference(item.get("path"), allow_extensionless=manager_name)
            except ValueError as error:
                invalid.append({"path": str(item.get("path")), "state": "invalid", "error": str(error)})
                continue
            key = category, path
            task = downloads.active(key)
            if category and not task:
                has_extension = Path(path).suffix.lower() in EXTENSIONS
                present = installed_lora_name(folders[category], path) if manager_name and not has_extension else \
                    installed(folders[category], path)
                if present:
                    continue
            hint = mirror(item.get("hint"), path.rsplit("/", 1)[-1])
            if key not in missing or hint:
                missing[key] = {"category": category, "path": path, "hint": hint,
                                "state": "pending", **({"managerName": True} if manager_name else {}), **(task or {})}
        return web.json_response({"directories": folders, "defaults": await preferences(folders),
                                  "items": [*missing.values(), *invalid]})

    @routes.post("/yxnode/models/lookup")
    async def lookup(request):
        item = await body(request)
        manager_name = item.get("managerName") is True and item.get("category") == "loras"
        try:
            if item.get("category") is None:
                category, path = None, reference(item.get("path"))
            else:
                category, path = model_key(item, directories(folder_paths), allow_extensionless=manager_name)
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        try:
            if manager_name and Path(path).suffix.lower() not in EXTENSIONS:
                result = await search.lookup_lora_name(path)
                if result.get("filename"):
                    parent = path.rpartition("/")[0]
                    result["path"] = f"{parent}/{result['filename']}" if parent else result["filename"]
            else:
                result = await search.lookup(category, path.rsplit("/", 1)[-1], item.get("hint"))
            return web.json_response(result)
        except ERRORS as error:
            return web.json_response({"error": f"查询模型来源失败：{error}"}, status=502)

    @routes.post("/yxnode/models/download")
    async def submit(request):
        folders = directories(folder_paths)
        selected = await preferences(folders)
        results = []
        for item in await items(request):
            try:
                category, path = key = model_key(item, folders)
                roots = folders[category]
                root = item.get("root", selected[category])
                if root not in roots:
                    raise ValueError("保存位置必须是该类型已注册的目录")
                url = mirror(item.get("url"), path.rsplit("/", 1)[-1])
                if not url:
                    raise ValueError("只支持同名的 Hugging Face 模型文件")
                result = await downloads.submit(key, roots, root, url)
            except ERRORS as error:
                result = {"state": "error", "error": str(error)}
            results.append(result)
        return web.json_response({"items": results})

    @routes.post("/yxnode/models/status")
    async def status(request):
        folders = directories(folder_paths)
        try:
            keys = [model_key(item, folders) for item in await items(request)]
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        results = await asyncio.gather(*(downloads.status(key, folders[key[0]]) for key in keys))
        return web.json_response({"items": results})

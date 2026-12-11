"""Missing-workflow LoRA lookup and FluxDown downloads."""

import asyncio
import json
import os
import re
import time
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

import folder_paths
from aiohttp import web
from server import PromptServer

ARCHIVE = "https://civitaiarchive.com"
DEFAULT_RPC = "http://127.0.0.1:17800/jsonrpc"
MODEL_EXTENSIONS = {".safetensors", ".sft", ".pt", ".pth", ".bin", ".ckpt", ".gguf"}
_LOOKUPS = {}
_TASKS = {}
_SEARCHES = {}
_DOWNLOAD_LOCK = asyncio.Lock()


class FluxRpcError(ValueError):
    pass


class NextDataParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside = False
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "script" and dict(attrs).get("id") == "__NEXT_DATA__":
            self.inside = True

    def handle_data(self, data):
        if self.inside:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "script":
            self.inside = False


def model_reference(value):
    if not isinstance(value, str):
        raise ValueError("LoRA 路径必须是字符串")
    reference = value.replace("\\", "/")
    parts = reference.split("/")
    if any(not part or part in {".", ".."} or re.search(r'[<>:"|?*\x00-\x1f]', part)
           or part.endswith((".", " ")) for part in parts):
        raise ValueError("LoRA 路径必须是模型目录内的相对路径")
    if Path(parts[-1]).suffix.lower() not in MODEL_EXTENSIONS:
        raise ValueError("不支持的 LoRA 文件扩展名")
    return reference


def local_file(reference):
    path = folder_paths.get_full_path("loras", reference.replace("/", os.sep))
    if path and not Path(f"{path}.aria2").exists():
        return path
    return None


def download_target(reference):
    roots = folder_paths.get_folder_paths("loras")
    if not roots:
        raise ValueError("ComfyUI 未配置 LoRA 目录")
    root = Path(roots[0]).resolve()
    target = root.joinpath(*reference.split("/"))
    if not target.resolve().is_relative_to(root):
        raise ValueError("LoRA 保存路径超出模型目录")
    return target


def archive_page(path, params=None):
    url = ARCHIVE + path
    if params:
        url += "?" + urlencode(params)
    request = Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
    with urlopen(request, timeout=25) as response:
        parser = NextDataParser()
        parser.feed(response.read().decode("utf-8"))
    if not parser.parts:
        raise ValueError("归档站未返回模型数据，请稍后重试")
    return json.loads("".join(parser.parts))["props"]["pageProps"]


def mirror_url(url, filename):
    if not isinstance(url, str):
        return None
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc.lower() not in {"huggingface.co", "www.huggingface.co"}:
        return None
    segments = parts.path.split("/")
    if len(segments) < 6 or segments[3] not in {"resolve", "blob"}:
        return None
    if unquote(segments[-1]) != filename:
        return None
    segments[3] = "resolve"
    query = [(key, value) for key, value in parse_qsl(parts.query) if key != "download"]
    query.append(("download", "true"))
    return urlunsplit(("https", "hf-mirror.net", "/".join(segments), urlencode(query), ""))


def lookup_file(filename):
    cached = _LOOKUPS.get(filename)
    if cached and time.monotonic() - cached[0] < 900:
        return cached[1]
    matched = False
    seen = set()
    page = 1
    processed = 0
    while True:
        data = archive_page("/search", {"q": filename, "rating": "all", "kind": "file", "page": page})["data"]
        results = data["results"]
        for entry in results:
            if entry.get("name") != filename or entry.get("type", "").upper() not in {"LORA", "LOCON"}:
                continue
            matched = True
            path = entry.get("url", "")
            if not re.fullmatch(r"/sha256/[a-fA-F0-9]{64}", path) or path in seen:
                continue
            seen.add(path)
            for file in archive_page(path).get("files", []):
                if file.get("filename") != filename:
                    continue
                url = mirror_url(file.get("url"), filename)
                if url:
                    result = {"state": "ready", "url": url, "source": ARCHIVE + path}
                    _LOOKUPS[filename] = (time.monotonic(), result)
                    return result
        processed += len(results)
        if not results or processed >= data["total_hits"]:
            break
        page += 1
    result = {"state": "no_huggingface" if matched else "not_found"}
    _LOOKUPS[filename] = (time.monotonic(), result)
    return result


async def lookup_match(filename):
    search = _SEARCHES.get(filename)
    if search is None:
        search = asyncio.create_task(asyncio.to_thread(lookup_file, filename))
        _SEARCHES[filename] = search
    try:
        return await asyncio.shield(search)
    finally:
        if search.done() and _SEARCHES.get(filename) is search:
            del _SEARCHES[filename]


def flux_rpc(method, params):
    rpc = os.environ.get("FLUXDOWN_RPC", DEFAULT_RPC)
    payload = {"jsonrpc": "2.0", "id": "yxnode", "method": method, "params": params}
    request = Request(rpc, data=json.dumps(payload).encode("utf-8"), headers={"Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=15) as response:
            result = json.load(response)
    except (URLError, TimeoutError) as error:
        raise ValueError("无法连接 FluxDown，请确认下载器正在运行且已开启 aria2 RPC 兼容 API") from error
    if "error" in result:
        raise FluxRpcError(f"FluxDown：{result['error'].get('message', 'RPC 调用失败')}")
    return result["result"]


def task_status(reference):
    task = _TASKS.get(reference)
    if task is None:
        return None
    try:
        status = flux_rpc("aria2.tellStatus", [task["gid"], ["status", "completedLength", "totalLength", "downloadSpeed", "errorMessage"]])
    except FluxRpcError as error:
        if not re.search(r"GID .+ (?:is )?not found", str(error), re.IGNORECASE):
            raise
        status = {"status": "removed", "errorMessage": "FluxDown 已清除此任务，可重新下载"}
    state = status["status"]
    if state == "complete" and not local_file(reference):
        state = "removed"
        status["errorMessage"] = "下载文件已移走，可重新下载"
    result = {"path": reference, "gid": task["gid"], "state": state,
              "completed": status.get("completedLength", "0"), "total": status.get("totalLength", "0"),
              "speed": status.get("downloadSpeed", "0"), "error": status.get("errorMessage", "")}
    task.update(result)
    return result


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


NETWORK_ERRORS = (HTTPError, URLError, TimeoutError, OSError, ValueError, KeyError)
routes = PromptServer.instance.routes


@routes.post("/yxnode/loras/scan")
async def scan_loras(request):
    body = await json_body(request)
    try:
        names = references(body)
        files = []
        for reference in names:
            task = _TASKS.get(reference)
            if task and task["state"] != "complete":
                files.append({"path": reference, "name": reference.rsplit("/", 1)[-1], "state": "pending"})
            elif not local_file(reference):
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
        result = await lookup_match(reference.rsplit("/", 1)[-1])
        task = _TASKS.get(reference)
        return web.json_response({"path": reference, **result, "task": dict(task) if task else None})
    except NETWORK_ERRORS as error:
        return web.json_response({"error": f"查询归档站失败：{error}"}, status=502)


@routes.post("/yxnode/loras/download")
async def download_loras(request):
    body = await json_body(request)
    try:
        names = references(body)
    except ValueError as error:
        return web.json_response({"error": str(error)}, status=400)
    results = []
    async with _DOWNLOAD_LOCK:
        for reference in names:
            try:
                task = _TASKS.get(reference)
                if task:
                    status = await asyncio.to_thread(task_status, reference)
                    if status["state"] not in {"error", "removed"}:
                        results.append(status)
                        continue
                if not task and local_file(reference):
                    results.append({"path": reference, "state": "complete"})
                    continue
                filename = reference.rsplit("/", 1)[-1]
                match = await lookup_match(filename)
                if match["state"] != "ready":
                    raise ValueError("没有完全匹配的 Hugging Face 下载链接")
                target = download_target(reference)
                await asyncio.to_thread(target.parent.mkdir, parents=True, exist_ok=True)
                options = {"dir": target.parent.as_posix(), "out": target.name,
                           "continue": "true", "allow-overwrite": "false", "auto-file-renaming": "false"}
                gid = await asyncio.to_thread(flux_rpc, "aria2.addUri", [[match["url"]], options])
                task = {"path": reference, "gid": gid, "state": "waiting"}
                _TASKS[reference] = task
                results.append(dict(task))
            except NETWORK_ERRORS as error:
                results.append({"path": reference, "state": "error", "error": str(error)})
    return web.json_response({"items": results})


@routes.post("/yxnode/loras/status")
async def lora_status(request):
    body = await json_body(request)
    try:
        names = references(body)
    except ValueError as error:
        return web.json_response({"error": str(error)}, status=400)
    async def read_status(reference):
        try:
            return await asyncio.to_thread(task_status, reference)
        except NETWORK_ERRORS as error:
            return {"path": reference, "state": "unavailable", "error": str(error)}
    items = await asyncio.gather(*(read_status(reference) for reference in names))
    return web.json_response({"items": [item for item in items if item is not None]})

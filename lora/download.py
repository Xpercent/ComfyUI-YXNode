"""FluxDown RPC and per-registration download state."""

import asyncio
import json
import os
import re
from urllib.error import URLError
from urllib.request import Request, urlopen

from .storage import download_target, local_file

DEFAULT_RPC = "http://127.0.0.1:17800/jsonrpc"
SERVICE_ERRORS = (OSError, ValueError, KeyError, TypeError)


class FluxRpcError(ValueError):
    pass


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


def task_status(reference, gid, roots):
    try:
        status = flux_rpc("aria2.tellStatus", [gid, ["status", "completedLength", "totalLength", "downloadSpeed", "errorMessage"]])
    except FluxRpcError as error:
        if not re.search(r"GID .+ (?:is )?not found", str(error), re.IGNORECASE):
            raise
        status = {"status": "removed", "errorMessage": "FluxDown 已清除此任务，可重新下载"}
    state = status["status"]
    if state not in {"waiting", "active", "paused", "error", "removed", "complete"}:
        raise ValueError("FluxDown 返回未知任务状态")
    if state in {"error", "removed", "complete"} and local_file(reference, roots):
        state = "complete"
        status["errorMessage"] = ""
    elif state == "complete":
        state = "removed"
        status["errorMessage"] = "下载文件已移走，可重新下载"
    result = {"path": reference, "gid": gid, "state": state,
              "completed": status.get("completedLength", "0"), "total": status.get("totalLength", "0"),
              "speed": status.get("downloadSpeed", "0"), "error": status.get("errorMessage", "")}
    return result


class Downloads:
    def __init__(self, search):
        self.search = search
        self.tasks = {}
        self.pending = {}

    def snapshot(self, reference, roots):
        task = self.tasks.get(reference)
        if task and task["state"] == "complete" and not local_file(reference, roots):
            return {**task, "state": "removed", "error": "下载文件已移走，可重新下载"}
        return task

    def missing(self, reference, roots):
        task = self.tasks.get(reference)
        if task and task["state"] in {"waiting", "active", "paused"}:
            return True
        return not local_file(reference, roots)

    async def status(self, reference, roots):
        task = self.tasks.get(reference)
        if not task:
            return None
        try:
            result = await asyncio.to_thread(task_status, reference, task["gid"], roots)
        except SERVICE_ERRORS as error:
            result = {**task, "state": "unavailable", "error": str(error)}
        # A slower poll must never overwrite a newer status or a replacement GID.
        if self.tasks.get(reference) is not task:
            return self.tasks.get(reference)
        if result["state"] != "unavailable":
            self.tasks[reference] = result
        return result

    async def submit(self, reference, roots, directory):
        pending = self.pending.get(reference)
        if pending is None:
            pending = asyncio.create_task(self._submit(reference, roots, directory))
            self.pending[reference] = pending
            pending.add_done_callback(lambda _: self.pending.pop(reference))
        return await asyncio.shield(pending)

    async def _submit(self, reference, roots, directory):
        try:
            task = self.snapshot(reference, roots)
            if task and task["state"] in {"waiting", "active", "paused"}:
                status = await self.status(reference, roots)
                if status["state"] not in {"error", "removed"}:
                    return status
            if local_file(reference, roots):
                return {"path": reference, "state": "complete"}
            match = await self.search.lookup(reference.rsplit("/", 1)[-1])
            if match["state"] != "ready":
                raise ValueError("没有完全匹配的 Hugging Face 下载链接")
            if local_file(reference, roots):
                return {"path": reference, "state": "complete"}
            target = download_target(reference, directory)
            await asyncio.to_thread(target.parent.mkdir, parents=True, exist_ok=True)
            options = {"dir": target.parent.as_posix(), "out": target.name,
                       "continue": "true", "allow-overwrite": "false", "auto-file-renaming": "false"}
            gid = await asyncio.to_thread(flux_rpc, "aria2.addUri", [[match["url"]], options])
            if not isinstance(gid, str) or not gid:
                raise ValueError("FluxDown 未返回任务 ID")
            task = {"path": reference, "gid": gid, "state": "waiting"}
            self.tasks[reference] = task
            return task
        except SERVICE_ERRORS as error:
            return {"path": reference, "state": "error", "error": str(error)}

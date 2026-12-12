"""Blocking FluxDown operations for a caller-validated URL and destination."""

import json
import os
import re
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen

DEFAULT_RPC = "http://127.0.0.1:17800/jsonrpc"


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


def submit(url: str, target: Path) -> str:
    target.parent.mkdir(parents=True, exist_ok=True)
    options = {
        "dir": target.parent.as_posix(), "out": target.name, "continue": "true",
        "allow-overwrite": "false", "auto-file-renaming": "false",
    }
    gid = flux_rpc("aria2.addUri", [[url], options])
    if not isinstance(gid, str) or not gid:
        raise ValueError("FluxDown 未返回任务 ID")
    return gid


def task_status(gid: str) -> dict:
    try:
        status = flux_rpc("aria2.tellStatus", [gid, ["status", "completedLength", "totalLength", "downloadSpeed", "errorMessage"]])
    except FluxRpcError as error:
        if not re.search(r"GID .+ (?:is )?not found", str(error), re.IGNORECASE):
            raise
        status = {"status": "removed", "errorMessage": "FluxDown 已清除此任务，可重新下载"}
    state = status["status"]
    if state not in {"waiting", "active", "paused", "error", "removed", "complete"}:
        raise ValueError("FluxDown 返回未知任务状态")
    return {
        "gid": gid, "state": state,
        "completed": status.get("completedLength", "0"), "total": status.get("totalLength", "0"),
        "speed": status.get("downloadSpeed", "0"), "error": status.get("errorMessage", ""),
    }

"""Track FluxDown jobs by category and workflow-relative model path."""

import asyncio

from . import download
from .model_storage import installed, target

ERRORS = (OSError, ValueError, KeyError, TypeError)
ACTIVE = {"waiting", "active", "paused"}


class Downloads:
    def __init__(self):
        self.tasks = {}
        self.pending = {}

    def active(self, key):
        task = self.tasks.get(key)
        return task if task and task["state"] in ACTIVE else None

    async def status(self, key, roots):
        task = self.tasks.get(key)
        if not task:
            return {"state": "removed", "error": "任务不存在，请重新扫描"}
        try:
            result = await asyncio.to_thread(download.task_status, task["gid"])
            result["root"] = task["root"]
            if result["state"] not in ACTIVE:
                if installed(roots, key[1]):
                    result.update(state="complete", error="")
                elif result["state"] == "complete":
                    result.update(state="removed", error="未找到下载文件，请重试")
        except ERRORS as error:
            result = {**task, "state": "unavailable", "error": str(error)}
        if self.tasks[key] is not task:
            return self.tasks[key]
        if result["state"] != "unavailable":
            self.tasks[key] = result
        return result

    async def submit(self, key, roots, root, url):
        if key not in self.pending:
            job = asyncio.create_task(self._submit(key, roots, root, url))
            self.pending[key] = job
            job.add_done_callback(lambda _: self.pending.pop(key))
        return await asyncio.shield(self.pending[key])

    async def _submit(self, key, roots, root, url):
        if self.active(key):
            status = await self.status(key, roots)
            if status["state"] not in {"removed", "error"}:
                return status
        if installed(roots, key[1]):
            return {"state": "complete"}
        file = target(root, key[1])
        gid = await asyncio.to_thread(download.submit, url, file)
        task = {"state": "waiting", "gid": gid, "root": root}
        self.tasks[key] = task
        return task

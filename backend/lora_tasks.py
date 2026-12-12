"""LoRA lookup, deduplication and local file reconciliation per route table."""

import asyncio

from . import download
from .lora_storage import download_target, local_file

SERVICE_ERRORS = (OSError, ValueError, KeyError, TypeError)


def lora_status(reference, gid, roots):
    result = download.task_status(gid)
    result["path"] = reference
    if result["state"] in {"error", "removed", "complete"} and local_file(reference, roots):
        result.update(state="complete", error="")
    elif result["state"] == "complete":
        result.update(state="removed", error="下载文件已移走，可重新下载")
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
            result = await asyncio.to_thread(lora_status, reference, task["gid"], roots)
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
            gid = await asyncio.to_thread(download.submit, match["url"], target)
            task = {"path": reference, "gid": gid, "state": "waiting"}
            self.tasks[reference] = task
            return task
        except SERVICE_ERRORS as error:
            return {"path": reference, "state": "error", "error": str(error)}

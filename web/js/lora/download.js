import { workflowLoras } from "./scan.js";

const INITIAL = "扫描当前工作流中的缺失 LoRA";
const ACTIVE = new Set(["waiting", "active", "paused", "unavailable"]);
const LABELS = {
    pending: "等待查询", querying: "正在查询", ready: "可下载", no_huggingface: "没有同名 Hugging Face 镜像",
    not_found: "未找到完全匹配的 LoRA", lookup_error: "查询失败", submitting: "正在提交",
    waiting: "已提交 FluxDown，等待下载", active: "正在下载", paused: "已暂停", complete: "下载完成",
    error: "下载失败", removed: "任务已移除", unavailable: "暂时无法读取 FluxDown 进度",
};

export function downloadable(item) {
    return Boolean(item.url) && !ACTIVE.has(item.state) && item.state !== "submitting" && item.state !== "complete";
}

function pollable(item) {
    return item.gid && ACTIVE.has(item.state);
}

export function taskLabel(item) {
    if (item.state !== "active") return LABELS[item.state] ?? item.state;
    const completed = Number(item.completed ?? 0);
    const total = Number(item.total ?? 0);
    const amount = total > 0 ? `${Math.floor(completed * 100 / total)}%` : `${(completed / 1048576).toFixed(1)} MB`;
    return `下载中 ${amount} · ${(Number(item.speed ?? 0) / 1048576).toFixed(1)} MB/s`;
}

export function createDownloads({ fetchApi, refresh, onChange }) {
    const state = {
        items: [], scanning: false, message: INITIAL, directory: null,
        get canDownload() { return Boolean(this.directory?.settings?.directory) && !this.directory.busy; },
    };
    let pendingSave;
    let workflow = new AbortController();
    let pollTimer;
    let polling = false;

    async function request(action, body, signal) {
        const options = body === undefined ? undefined : {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
        };
        const response = await fetchApi(`/yxnode/loras/${action}`, options);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? `请求失败 (${response.status})`);
        return data;
    }

    // Settings belong to the mount, not the workflow. A remount must read after any outstanding save.
    async function updateDirectory(directory) {
        const view = state.directory;
        view.busy = true;
        view.error = "";
        onChange(state, true);
        let save;
        try {
            if (directory === undefined) {
                if (pendingSave) await pendingSave.catch(() => {});
                if (view !== state.directory) return;
                view.settings = await request("settings");
            } else {
                save = pendingSave = request("settings", { directory });
                view.settings = await save;
            }
        } catch (error) {
            view.error = error.message;
        } finally {
            if (save === pendingSave) pendingSave = undefined;
            view.busy = false;
            if (view === state.directory) onChange(state, true);
        }
    }

    function cancelWorkflow() {
        workflow.abort();
        workflow = new AbortController();
        state.scanning = false;
        clearTimeout(pollTimer);
        polling = false;
    }

    async function scan(root) {
        cancelWorkflow();
        const { signal } = workflow;
        state.scanning = true;
        state.items = [];
        state.message = "正在检查本地 LoRA 文件…";
        onChange(state);
        try {
            const { items } = await request("scan", { names: workflowLoras(root) }, signal);
            if (signal.aborted) return;
            state.items = items;
            if (!items.length) {
                state.message = "当前工作流没有缺失的 LoRA";
                return;
            }
            state.message = `发现 ${items.length} 个缺失 LoRA，正在查询…`;
            onChange(state);
            // Share one iterator so at most three archive lookups run at once.
            const queue = items.values();
            let resolved = 0;
            async function worker() {
                for (const item of queue) {
                    if (signal.aborted) return;
                    item.state = "querying";
                    onChange(state);
                    try {
                        const result = await request("lookup", { name: item.path }, signal);
                        if (signal.aborted) return;
                        Object.assign(item, result, result.task);
                    } catch (error) {
                        if (signal.aborted) return;
                        item.state = "lookup_error";
                        item.error = error.message;
                    }
                    resolved++;
                    state.message = `缺失 ${items.length} 个 · 已查询 ${resolved}/${items.length}`;
                    onChange(state);
                }
            }
            await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker));
            if (signal.aborted) return;
            const ready = items.filter((item) => item.url).length;
            state.message = `缺失 ${items.length} 个 · 有 HF 镜像 ${ready} 个 · 无可用链接 ${items.length - ready} 个`;
        } catch (error) {
            if (!signal.aborted) state.message = error.message;
        } finally {
            if (!signal.aborted) {
                state.scanning = false;
                onChange(state);
                schedulePoll();
            }
        }
    }

    function schedulePoll() {
        clearTimeout(pollTimer);
        if (state.directory && !polling && state.items.some(pollable)) {
            pollTimer = setTimeout(() => {
                polling = true;
                return updateTasks("status", state.items.filter(pollable));
            }, 1500);
        }
    }

    function download(selected = state.items) {
        if (!state.canDownload) return;
        const items = selected.filter(downloadable);
        if (!items.length) return;
        for (const item of items) {
            item.state = "submitting";
            delete item.error;
        }
        onChange(state);
        return updateTasks("download", items, state.directory.settings.directory);
    }

    async function updateTasks(action, selected, directory) {
        const { signal } = workflow;
        const byPath = new Map(selected.map((item) => [item.path, item]));
        try {
            const data = await request(action, { names: [...byPath.keys()], directory }, action === "status" ? signal : undefined);
            if (signal.aborted) return;
            let completed = false;
            for (const result of data.items) {
                const item = byPath.get(result.path);
                if (!item) continue;
                completed ||= result.state === "complete" && item.state !== "complete";
                delete item.error;
                Object.assign(item, result);
            }
            if (completed) {
                onChange(state);
                try {
                    await refresh();
                } catch (error) {
                    if (!signal.aborted) state.message = `文件已下载，刷新模型列表失败：${error.message}`;
                }
            }
        } catch (error) {
            if (signal.aborted) return;
            const failed = action === "status" ? "unavailable" : "error";
            for (const item of selected) Object.assign(item, { state: failed, error: error.message });
        } finally {
            if (!signal.aborted) {
                if (action === "status") polling = false;
                onChange(state);
                schedulePoll();
            }
        }
    }

    function mount() {
        state.directory = {};
        const loading = updateDirectory();
        schedulePoll();
        return loading;
    }

    function unmount() {
        cancelWorkflow();
        state.directory = null;
        // Keep known tasks for polling on reopen, but don't lock out rescans on a discarded submission.
        for (const item of state.items) if (item.state === "submitting") item.state = "ready";
    }

    function reset() {
        cancelWorkflow();
        state.items = [];
        state.message = INITIAL;
        if (state.directory) onChange(state);
    }

    return { state, mount, unmount, reset, scan, download, updateDirectory };
}

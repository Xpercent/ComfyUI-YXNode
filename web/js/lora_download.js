import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const MODEL_FILE = /\.(?:safetensors|sft|pt|pth|bin|ckpt|gguf)$/i;
const ACTIVE = new Set(["submitting", "waiting", "active", "paused", "unavailable"]);
const LABELS = {
    pending: "等待查询", querying: "正在查询", ready: "可下载", no_huggingface: "没有同名 Hugging Face 镜像",
    not_found: "未找到完全匹配的 LoRA", lookup_error: "查询失败", submitting: "正在提交",
    waiting: "已提交 FluxDown，等待下载", active: "正在下载", paused: "已暂停", complete: "下载完成",
    error: "下载失败", removed: "任务已移除", unavailable: "暂时无法读取 FluxDown 进度",
};

let panel;
let directoryView;
let pendingDirectorySave;
let items = [];
let scanning = false;
let message = "扫描当前工作流中的缺失 LoRA";
let generation = 0;
let lookupController;
let pollTimer;
let polling = false;

function workflowLoras(root) {
    const names = new Set();
    const collect = (value) => {
        if (typeof value === "string") {
            if (MODEL_FILE.test(value)) names.add(value.replaceAll("\\", "/"));
        } else if (Array.isArray(value)) {
            for (const entry of value) collect(entry);
        } else if (value && typeof value === "object") {
            for (const entry of Object.values(value)) collect(entry);
        }
    };
    for (const graph of [root, ...(root?.subgraphs?.values() ?? [])]) {
        for (const node of graph?.nodes ?? []) {
            const serialized = node.last_serialization;
            const loraNode = /lora|locon/i.test(serialized?.type ?? node.comfyClass ?? node.type);
            for (const widget of node.widgets ?? []) {
                if (loraNode || /lora|locon/i.test(widget.name)) collect(widget.value);
            }
            if (loraNode && !node.widgets?.length) collect(serialized?.widgets_values ?? node.widgets_values);
        }
    }
    return [...names];
}

async function request(action, options) {
    const response = await api.fetchApi(`/yxnode/loras/${action}`, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? `请求失败 (${response.status})`);
    return data;
}

function post(action, body, signal) {
    return request(action, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
    });
}

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function button(text, action) {
    const node = element("button", text);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
}

function renderDirectory(view) {
    const label = element("label", "下载目录", "yxnode-lora-directory");
    const select = element("select");
    for (const directory of view.settings?.directories ?? []) {
        const option = element("option", directory);
        option.value = directory;
        select.append(option);
    }
    select.value = view.settings?.directory ?? "";
    select.disabled = view.busy || !view.settings?.directory;
    select.addEventListener("change", () => updateDirectory(view, select.value));
    label.append(select);
    const status = element("p", view.error || (view.busy ? "正在读取或保存下载目录…"
        : !view.settings?.directory ? "ComfyUI 尚未注册 LoRA 目录。" : ""), "yxnode-sidebar-status");
    status.setAttribute("role", "status");
    status.hidden = !status.textContent;
    view.container.replaceChildren(label, status);
    if (view.error && !view.settings) {
        view.container.append(button("重新读取下载目录", () => updateDirectory(view)));
    }
}

async function updateDirectory(view, directory) {
    view.busy = true;
    view.error = "";
    renderDirectory(view);
    render();
    let save;
    try {
        if (directory === undefined) {
            await pendingDirectorySave?.catch(() => {});
            view.settings = await request("settings");
        } else {
            save = pendingDirectorySave = post("settings", { directory });
            view.settings = await save;
        }
    } catch (error) {
        view.error = error.message;
    } finally {
        if (save === pendingDirectorySave) pendingDirectorySave = undefined;
        view.busy = false;
        if (view === directoryView) {
            renderDirectory(view);
            render();
        }
    }
}

function downloadable(item) {
    return Boolean(item.url) && !ACTIVE.has(item.state) && item.state !== "complete";
}

function taskLabel(item) {
    if (item.state !== "active") return LABELS[item.state] ?? item.state;
    const completed = Number(item.completed ?? 0);
    const total = Number(item.total ?? 0);
    const amount = total > 0 ? `${Math.floor(completed * 100 / total)}%` : `${(completed / 1048576).toFixed(1)} MB`;
    return `下载中 ${amount} · ${(Number(item.speed ?? 0) / 1048576).toFixed(1)} MB/s`;
}

function render() {
    if (!panel) return;
    const canDownload = !directoryView.busy && Boolean(directoryView.settings?.directory);
    const toolbar = element("div", "", "yxnode-sidebar-toolbar");
    const scan = button(scanning ? "正在扫描…" : "扫描当前工作流", scanWorkflow);
    scan.disabled = scanning || items.some((item) => item.state === "submitting");
    const all = button("全部下载", () => download(items.filter(downloadable)));
    all.disabled = !canDownload || !items.some(downloadable) || items.some((item) => item.state === "submitting");
    toolbar.append(scan, all);
    const status = element("p", message, "yxnode-sidebar-status");
    status.setAttribute("role", "status");
    const list = element("div", "", "yxnode-sidebar-list");
    // Keep actionable results above unmatched and failed lookups, without changing scan order.
    const sorted = [...items].sort((a, b) => Number(Boolean(b.url)) - Number(Boolean(a.url)));
    for (const item of sorted) {
        const row = element("article", "", "yxnode-lora-row");
        const info = element("div", "", "yxnode-lora-info");
        info.append(element("strong", item.name));
        if (item.path !== item.name) info.append(element("small", item.path));
        if (item.url) {
            const link = element("a", "HF 镜像下载链接");
            link.href = item.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            info.append(link);
        }
        const state = element("small", taskLabel(item));
        if (item.error) state.append(document.createTextNode(` · ${item.error}`));
        if (["error", "lookup_error", "unavailable"].includes(item.state)) state.className = "yxnode-lora-error";
        info.append(state);
        row.append(info);
        if (item.url) {
            const start = button(["error", "removed"].includes(item.state) ? "重试" : "下载", () => download([item]));
            start.disabled = !canDownload || !downloadable(item);
            start.setAttribute("aria-label", `下载 ${item.name}`);
            row.append(start);
        }
        list.append(row);
    }
    panel.replaceChildren(toolbar, status, list);
}

function cancelLookup() {
    generation++;
    lookupController?.abort();
    lookupController = undefined;
    scanning = false;
    clearTimeout(pollTimer);
}

async function scanWorkflow() {
    cancelLookup();
    const current = generation;
    lookupController = new AbortController();
    const signal = lookupController.signal;
    scanning = true;
    items = [];
    message = "正在检查本地 LoRA 文件…";
    render();
    try {
        const data = await post("scan", { names: workflowLoras(app.rootGraph) }, signal);
        if (current !== generation) return;
        items = data.items;
        message = items.length ? `发现 ${items.length} 个缺失 LoRA，正在查询…` : "当前工作流没有缺失的 LoRA";
        render();
        // A small worker pool keeps long workflows responsive and limits archive requests.
        const queue = items.values();
        let resolved = 0;
        const worker = async () => {
            for (const item of queue) {
                if (current !== generation) return;
                item.state = "querying";
                render();
                try {
                    const result = await post("lookup", { name: item.path }, signal);
                    if (current !== generation) return;
                    Object.assign(item, result);
                    if (result.task) Object.assign(item, result.task);
                } catch (error) {
                    if (current !== generation) return;
                    item.state = "lookup_error";
                    item.error = error.message;
                }
                resolved++;
                message = `缺失 ${items.length} 个 · 已查询 ${resolved}/${items.length}`;
                render();
            }
        };
        await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker));
        if (current !== generation) return;
        const ready = items.filter((item) => item.url).length;
        message = items.length ? `缺失 ${items.length} 个 · 有 HF 镜像 ${ready} 个 · 无可用链接 ${items.length - ready} 个` : message;
    } catch (error) {
        if (current !== generation) return;
        message = error.message;
    } finally {
        if (current === generation) {
            scanning = false;
            render();
            schedulePoll();
        }
    }
}

async function download(selected) {
    const directory = directoryView.settings?.directory;
    if (!directory || directoryView.busy) return;
    selected = selected.filter(downloadable);
    if (!selected.length) return;
    const current = generation;
    for (const item of selected) {
        item.state = "submitting";
        delete item.error;
    }
    render();
    try {
        const data = await post("download", { names: selected.map((item) => item.path), directory });
        if (current !== generation) return;
        const byPath = new Map(selected.map((item) => [item.path, item]));
        for (const result of data.items) Object.assign(byPath.get(result.path), result);
    } catch (error) {
        if (current !== generation) return;
        for (const item of selected) Object.assign(item, { state: "error", error: error.message });
    } finally {
        if (current === generation) {
            render();
            schedulePoll();
        }
    }
}

function schedulePoll() {
    clearTimeout(pollTimer);
    if (panel && items.some((item) => item.gid && ACTIVE.has(item.state))) {
        pollTimer = setTimeout(poll, 1500);
    }
}

async function poll() {
    if (polling) return schedulePoll();
    const selected = items.filter((item) => item.gid && ACTIVE.has(item.state));
    if (!panel || !selected.length) return;
    polling = true;
    const current = generation;
    try {
        const data = await post("status", { names: selected.map((item) => item.path) });
        if (current !== generation) return;
        const byPath = new Map(selected.map((item) => [item.path, item]));
        let completed = false;
        for (const result of data.items) {
            const item = byPath.get(result.path);
            if (!item) continue;
            completed ||= result.state === "complete" && item.state !== "complete";
            Object.assign(item, result);
        }
        render();
        if (completed) {
            try {
                await app.refreshComboInNodes();
            } catch (error) {
                if (current === generation) message = `文件已下载，刷新模型列表失败：${error.message}`;
            }
        }
    } catch (error) {
        if (current !== generation) return;
        for (const item of selected) Object.assign(item, { state: "unavailable", error: error.message });
    } finally {
        polling = false;
        if (current === generation) {
            render();
            schedulePoll();
        }
    }
}

export function mountLora(container) {
    const settingsContainer = element("div", "", "yxnode-lora-settings");
    panel = element("div", "", "yxnode-sidebar-page");
    container.replaceChildren(settingsContainer, panel);
    directoryView = { container: settingsContainer };
    void updateDirectory(directoryView);
    schedulePoll();
}

export function unmountLora() {
    cancelLookup();
    panel = undefined;
    directoryView = undefined;
}

export function resetLora() {
    cancelLookup();
    items = [];
    message = "扫描当前工作流中的缺失 LoRA";
    render();
}

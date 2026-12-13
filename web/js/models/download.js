import { missingModels } from "./scan.js";

const ACTIVE = new Set(["waiting", "active", "paused", "unavailable"]);
const INITIAL = "扫描当前工作流，查看 ComfyUI 确认缺失的模型。";

export function downloadable(item) {
    return Boolean(item.category && item.url) && ["ready", "error", "removed"].includes(item.state);
}

export function createDownloads({ app, fetchApi, render }) {
    const state = { items: [], directories: {}, defaults: {}, scanning: false, message: INITIAL,
        settingsOpen: false, settingsBusy: false, settingsError: "" };
    let workflow = new AbortController();
    let timer;
    let polling = false;

    async function request(action, data, signal) {
        const response = await fetchApi(`/yxnode/models/${action}`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal,
        });
        if (!response.ok) {
            const text = await response.text();
            let message;
            try { message = JSON.parse(text).error; } catch { message = text; }
            throw new Error(message || `请求失败 (${response.status})`);
        }
        return response.json();
    }

    async function settings(category, root) {
        if (state.settingsBusy) return;
        state.settingsOpen = true;
        state.settingsBusy = true;
        state.settingsError = "";
        render(state);
        try {
            const result = category ? await request("settings", { category, root }) : await request("scan", { items: [] });
            state.directories = result.directories;
            state.defaults = result.defaults;
        } catch (error) {
            state.settingsError = error.message;
        } finally {
            state.settingsBusy = false;
            render(state);
        }
    }

    function toggleSettings() {
        if (!state.settingsOpen) return settings();
        state.settingsOpen = false;
        render(state);
    }

    function cancel() {
        workflow.abort();
        workflow = new AbortController();
        clearTimeout(timer);
        polling = false;
        state.scanning = false;
        state.items = [];
        state.message = INITIAL;
    }

    async function lookup(item, signal) {
        item.state = "querying";
        render(state);
        try {
            const { path, category, hint, managerName } = item;
            const result = await request("lookup", { path, category, hint, managerName }, signal);

            if (!signal.aborted) Object.assign(item, result);
        } catch (error) {
            if (!signal.aborted) Object.assign(item, { state: "lookup_error", error: error.message });
        }
        if (!signal.aborted) render(state);
    }

    async function scan() {
        cancel();
        const { signal } = workflow;
        state.scanning = true;
        state.message = "正在核对工作流和本地模型…";
        render(state);
        try {
            const candidates = await missingModels(app);
            if (signal.aborted) return;
            const { directories, defaults, items } = await request("scan", { items: candidates }, signal);
            if (signal.aborted) return;
            state.directories = directories;
            state.defaults = defaults;
            state.items = items;
            state.message = items.length ? "" : "当前工作流没有检测到缺失模型。";
            schedule();
            const queue = items.filter(item => item.state === "pending").values();
            async function worker() {
                for (const item of queue) {
                    if (signal.aborted) return;
                    if (item.state === "pending") await lookup(item, signal);
                }
            }
            await Promise.all(Array.from({ length: Math.min(items.length, 3) }, worker));
        } catch (error) {
            if (!signal.aborted) state.message = `扫描失败：${error.message}`;
        } finally {
            if (!signal.aborted) {
                state.scanning = false;
                render(state);
            }
        }
    }

    async function classify(item, category) {
        const { signal } = workflow;
        const candidate = { category, path: item.path, hint: item.hint };
        const row = { ...item, state: "checking", error: "" };
        // Detach any pending filename-only lookup; it must not overwrite the typed result.
        state.items[state.items.indexOf(item)] = row;
        item.state = "checking";
        render(state);
        try {
            const { items } = await request("scan", { items: [candidate] }, signal);
            if (signal.aborted) return;
            if (!items.length || state.items.some(other => other.category === category && other.path === item.path)) {
                state.items.splice(state.items.indexOf(row), 1);
                if (!state.items.length) state.message = "当前工作流没有检测到缺失模型。";
            } else {
                Object.assign(row, items[0]);
                if (row.state === "pending") {
                    if (row.url && (!row.matchedCategory || row.matchedCategory === category)) {
                        row.state = "ready";
                    } else {
                        delete row.url;
                        await lookup(row, signal);
                    }
                }
            }
        } catch (error) {
            if (!signal.aborted) Object.assign(row, { state: "lookup_error", error: error.message });
        }
        if (!signal.aborted) { render(state); schedule(); }
    }

    function schedule() {
        clearTimeout(timer);
        if (polling || !state.items.some(item => ACTIVE.has(item.state))) return;
        timer = setTimeout(() => {
            polling = true;
            return update("status", state.items.filter(item => ACTIVE.has(item.state)));
        }, 1500);
    }

    async function update(action, selected) {
        const { signal } = workflow;
        const items = selected.map(({ category, path, root, url }) => action === "status"
            ? { category, path } : { category, path, root: root ?? state.defaults[category], url });
        try {
            const result = await request(action, { items }, signal);
            if (signal.aborted) return;
            for (const [index, task] of result.items.entries()) {
                Object.assign(selected[index], { error: "" }, task);
            }
            if (selected.some(item => item.state === "complete")) {
                render(state);
                try { await app.refreshMissingModels({ silent: true }); }
                catch (error) {
                    if (!signal.aborted) state.message = `下载完成，刷新模型列表失败：${error.message}`;
                }
            }
        } catch (error) {
            if (signal.aborted) return;
            const failed = action === "status" ? "unavailable" : "error";
            for (const item of selected) Object.assign(item, { state: failed, error: error.message });
        } finally {
            if (!signal.aborted) {
                if (action === "status") polling = false;
                render(state);
                schedule();
            }
        }
    }

    function download(selected = state.items) {
        if (state.settingsBusy) return;
        const items = selected.filter(downloadable);
        if (!items.length) return;
        for (const item of items) Object.assign(item, { state: "submitting", error: "" });
        render(state);
        return update("download", items);
    }

    return { scan, classify, download, settings, toggleSettings, reset() { cancel(); render(state); } };
}

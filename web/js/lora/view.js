import { app } from "../../../../scripts/app.js";
import { api } from "../../../../scripts/api.js";
import { button, element } from "../dom.js";
import { createDownloads, downloadable, taskLabel } from "./download.js";

let settingsContainer;
let panel;
const downloads = createDownloads({
    fetchApi: (path, options) => api.fetchApi(path, options),
    refresh: () => app.refreshComboInNodes(),
    onChange: render,
});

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
    select.addEventListener("change", () => downloads.updateDirectory(select.value));
    label.append(select);
    const status = element("p", view.error || (view.busy ? "正在读取或保存下载目录…"
        : !view.settings?.directory ? "ComfyUI 尚未注册 LoRA 目录。" : ""), "yxnode-sidebar-status");
    status.setAttribute("role", "status");
    status.hidden = !status.textContent;
    settingsContainer.replaceChildren(label, status);
    if (view.error && !view.settings) {
        settingsContainer.append(button("重新读取下载目录", () => downloads.updateDirectory()));
    }
}

function render({ directory, canDownload, scanning, items, message }, directoryChanged) {
    if (directoryChanged) renderDirectory(directory);
    const toolbar = element("div", "", "yxnode-sidebar-toolbar");
    const submitting = items.some((item) => item.state === "submitting");
    const scan = button(scanning ? "正在扫描…" : "扫描当前工作流", () => downloads.scan(app.rootGraph));
    scan.disabled = scanning || submitting;
    const all = button("全部下载", () => downloads.download());
    all.disabled = !canDownload || !items.some(downloadable) || submitting;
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
            const links = element("div", "", "yxnode-lora-links");
            if (item.source) {
                const archive = element("a", "CivArchive");
                archive.href = item.source;
                archive.target = "_blank";
                archive.rel = "noopener noreferrer";
                links.append(archive);
            }
            const link = element("a", "HF 镜像下载链接");
            link.href = item.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            links.append(link);
            info.append(links);
        }
        const state = element("small", taskLabel(item));
        if (item.error) state.append(document.createTextNode(` · ${item.error}`));
        if (["error", "lookup_error", "unavailable"].includes(item.state)) state.className = "yxnode-lora-error";
        info.append(state);
        row.append(info);
        if (item.url) {
            const start = button(["error", "removed"].includes(item.state) ? "重试" : "下载", () => downloads.download([item]));
            start.disabled = !canDownload || !downloadable(item);
            start.setAttribute("aria-label", `下载 ${item.name}`);
            row.append(start);
        }
        list.append(row);
    }
    panel.replaceChildren(toolbar, status, list);
}

export function mountLora(container) {
    settingsContainer = element("div", "", "yxnode-lora-settings");
    panel = element("div", "", "yxnode-sidebar-page");
    container.replaceChildren(settingsContainer, panel);
    void downloads.mount();
}

export function unmountLora() {
    downloads.unmount();
    panel = undefined;
    settingsContainer = undefined;
}

export function resetLora() {
    downloads.reset();
}

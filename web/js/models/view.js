import { app } from "../../../../scripts/app.js";
import { api } from "../../../../scripts/api.js";
import { button, element } from "../dom.js";
import { createDownloads, downloadable } from "./download.js";

const LABELS = {
    invalid: "无效路径", unclassified: "请先选择模型类型", pending: "等待查询", querying: "正在查询来源…", ready: "可下载",
    not_found: "没有同名下载源", lookup_error: "查询失败", submitting: "正在提交", waiting: "等待下载",
    paused: "已暂停", complete: "下载完成", removed: "任务已移除", error: "下载失败", unavailable: "暂时无法读取进度",
};
let panel;
const downloads = createDownloads({ app, fetchApi: (path, options) => api.fetchApi(path, options), render });

function progress(item) {
    if (item.state !== "active") return LABELS[item.state];
    const total = Number(item.total);
    const amount = total > 0 ? `${Math.floor(item.completed * 100 / total)}%` : `${(item.completed / 1048576).toFixed(1)} MB`;
    return `下载中 ${amount} · ${(item.speed / 1048576).toFixed(1)} MB/s`;
}

function selector(label, values, value, change) {
    const select = element("select");
    select.setAttribute("aria-label", label);
    if (!value) select.append(new Option("选择模型类型", "", true, true));
    for (const option of values) select.append(new Option(option, option));
    select.value = value ?? "";
    select.addEventListener("change", () => { if (select.value) change(select.value); });
    return select;
}

function sourceLink(label, url) {
    const link = element("a", label);
    link.href = url;
    link.title = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
}

function modelRow(item, directories) {
    const row = element("article", "", "yxnode-model-row");
    const info = element("div", "", "yxnode-model-info");
    const name = item.path.split("/").at(-1);
    info.append(element("strong", item.path));
    if (!item.category && item.state === "unclassified") {
        info.append(selector(`${name} 的模型类型`, Object.keys(directories), null,
            category => downloads.classify(item, category)));
    } else if (item.category) {
        info.append(element("small", item.category, "yxnode-model-type"));
        const roots = directories[item.category];
        if (roots.length > 1 && downloadable(item)) {
            info.append(selector(`${name} 的下载目录`, roots, item.root, root => { item.root = root; }));
        } else if (item.root) {
            info.append(element("small", item.root));
        }
    }
    if (item.url) {
        const links = element("div", "", "yxnode-model-links");
        const archive = item.source?.startsWith("https:");
        if (archive) links.append(sourceLink("CivArchive", item.source));
        links.append(sourceLink(archive ? "HF 镜像" : `HF 镜像 · ${item.source}`, item.url));
        info.append(links);
    }
    const status = element("small", progress(item));
    if (item.error) {
        status.append(document.createTextNode(` · ${item.error}`));
        status.className = "yxnode-model-error";
    }
    info.append(status);
    row.append(info);
    if (downloadable(item)) {
        const start = button(item.state === "ready" ? "下载" : "重试", () => downloads.download([item]));
        start.setAttribute("aria-label", `下载 ${item.path}`);
        row.append(start);
    }
    return row;
}

function render({ scanning, items, message, directories }) {
    if (!panel) return;
    const toolbar = element("div", "", "yxnode-sidebar-toolbar");
    const scan = button(scanning ? "正在扫描…" : "扫描当前工作流", downloads.scan);
    scan.disabled = scanning || items.some(item => item.state === "submitting");
    const all = button("全部下载", () => downloads.download());
    all.disabled = scanning || !items.some(downloadable);
    toolbar.append(scan, all);
    const ready = items.filter(downloadable).length;
    const remaining = items.filter(item => item.state !== "complete").length;
    const status = element("p", message || `缺失 ${remaining} 个 · 可下载 ${ready} 个`, "yxnode-sidebar-status");
    status.setAttribute("role", "status");
    const list = element("div", "", "yxnode-sidebar-list");
    const previous = panel.querySelector(".yxnode-sidebar-list");
    const scroll = previous?.scrollTop ?? 0;
    for (const item of items) list.append(modelRow(item, directories));
    panel.replaceChildren(toolbar, status, list);
    list.scrollTop = scroll;
}

export function mountModels(container) {
    panel = container;
    downloads.reset();
}

export function unmountModels() {
    panel = undefined;
    downloads.reset();
}

export function resetModels() {
    downloads.reset();
}

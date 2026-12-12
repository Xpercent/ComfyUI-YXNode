import { app } from "../../../scripts/app.js";
import { button, element } from "./dom.js";
import { mountModels, resetModels, unmountModels } from "./models/view.js";
import { renderExtraction } from "./lora/extract.js";
import { refreshRepair, renderRepair } from "./repair/view.js";

const SIDEBAR_ID = "yxnode";
const PAGES = [["models", "模型下载"], ["repair", "缺失节点替换"], ["extract", "LoRA 提取"]];
let selected = "models";
let views;

function selectPage(id) {
    selected = id;
    if (!views) return;
    for (const [key, { tab, page }] of views) {
        page.hidden = key !== id;
        if (page.hidden) tab.removeAttribute("aria-current");
        else tab.setAttribute("aria-current", "page");
    }
    if (id === "repair") renderRepair(views.get(id).page);
}

function openRepair() {
    const sidebar = app.extensionManager.sidebarTab;
    selectPage("repair");
    if (sidebar.activeSidebarTabId !== SIDEBAR_ID) sidebar.toggleSidebarTab(SIDEBAR_ID);
}

function render(container) {
    const header = element("header", "", "yxnode-sidebar-header");
    const close = button("×", () => app.extensionManager.sidebarTab.toggleSidebarTab(SIDEBAR_ID));
    close.setAttribute("aria-label", "关闭 YXNode 栏目");
    header.append(element("h2", "YXNode"), close);

    const nav = element("nav", "", "yxnode-sidebar-nav");
    nav.setAttribute("aria-label", "YXNode 栏目导航");
    container.classList.add("yxnode-sidebar");
    container.replaceChildren(header, nav);
    views = new Map();
    for (const [id, label] of PAGES) {
        const tab = button(label, () => {
            if (id !== selected) selectPage(id);
        });
        const page = element("section", "", "yxnode-sidebar-page");
        page.setAttribute("aria-label", label);
        views.set(id, { tab, page });
        nav.append(tab);
        container.append(page);
    }
    renderExtraction(views.get("extract").page);
    mountModels(views.get("models").page);
    selectPage(selected);
}

app.registerExtension({
    name: "YXNode.Sidebar",
    setup() {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = new URL("../css/sidebar.css", import.meta.url).href;
        document.head.append(style);
        app.extensionManager.sidebarTab.registerSidebarTab({
            id: SIDEBAR_ID, type: "custom", title: "YXNode", tooltip: "YXNode", icon: "pi pi-download",
            render,
            destroy() {
                unmountModels();
                views = undefined;
            },
        });
    },
    beforeLoadGraph() {
        resetModels();
        views?.get("repair").page.replaceChildren();
        if (views) renderExtraction(views.get("extract").page);
    },
    afterLoadGraph() {
        refreshRepair(openRepair, selected === "repair" ? views?.get("repair").page : undefined);
    },
});

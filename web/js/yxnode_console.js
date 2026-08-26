const { api } = window.comfyAPI.api;
const { app } = window.comfyAPI.app;

import {
    ensureState as ensureWorkflowState,
    activePreset as activeWorkflowPreset,
    setActivePreset as setWorkflowActivePreset,
    applyPreset as applyWorkflowPreset,
    updatePresetValues as updateWorkflowPresetValues,
    removePreset as removeWorkflowPreset,
    collectEditableWidgets,
    selectedNodes,
    nodeTitle,
    getNodeById,
    makeTarget,
    runGraphChange,
} from "./workflow_presets.js";

const API_PATH = "/yxnode/sampler-presets";
const PARAM_LABELS = {
    seed: "种子",
    control_after_generate: "生成后控制",
    steps: "步数",
    cfg: "CFG",
    sampler_name: "采样器",
    scheduler: "调度器",
    denoise: "降噪",
};
const BEHAVIORS = [
    ["fixed", "固定"],
    ["increment", "递增"],
    ["decrement", "递减"],
    ["randomize", "随机"],
];

function element(tag, className, text) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (text !== undefined) result.textContent = text;
    return result;
}

function iconButton(icon, title, action) {
    const button = element("button", "yx-icon-button");
    button.type = "button";
    button.title = title;
    button.setAttribute("aria-label", title);
    const iconElement = element("i", `pi ${icon}`);
    iconElement.setAttribute("aria-hidden", "true");
    button.append(iconElement);
    button.addEventListener("click", action);
    return button;
}

function installStyles() {
    if (document.getElementById("yxnode-console-styles")) return;
    const style = element("style");
    style.id = "yxnode-console-styles";
    style.textContent = `
        .yx-console-overlay { position: absolute; inset: 0; z-index: 30; box-sizing: border-box; display: grid; place-items: center; padding: 24px; overflow: hidden; background: rgba(0,0,0,.58); font-family: Inter, system-ui, sans-serif; color: var(--input-text, #e8e8e8); }
        .yx-console { width: min(940px, 96vw); height: min(670px, 88vh); display: grid; grid-template-columns: 188px minmax(0,1fr); overflow: hidden; border: 1px solid var(--border-color, #454545); border-radius: 8px; background: var(--comfy-menu-bg, #202020); box-shadow: 0 24px 70px rgba(0,0,0,.42); }
        .yx-console-nav { display: flex; flex-direction: column; gap: 4px; padding: 20px 12px; border-right: 1px solid var(--border-color, #424242); background: rgba(255,255,255,.025); }
        .yx-console-brand { margin: 0 10px 18px; color: var(--input-text, #f1f1f1); font-size: 15px; font-weight: 700; }
        .yx-console-nav button { width: 100%; min-height: 38px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--descrip-text, #b7b7b7); text-align: left; cursor: pointer; font: inherit; transition: background 0.15s, color 0.15s; }
        .yx-console-nav button:hover { background: rgba(255,255,255,.05); color: var(--input-text, #eee); }
        .yx-console-nav button.active { background: var(--comfy-input-bg, #343434); color: var(--input-text, #fff); font-weight: 600; }
        .yx-console-main { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
        .yx-console-header { min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 22px; border-bottom: 1px solid var(--border-color, #424242); }
        .yx-console-title { margin: 0; font-size: 17px; letter-spacing: 0; }
        .yx-console-content { min-width: 0; min-height: 0; flex: 1 1 auto; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; padding: 22px; }
        .yx-form { max-width: 620px; display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px; }
        .yx-field { min-width: 0; display: flex; flex-direction: column; gap: 7px; }
        .yx-field.full { grid-column: 1 / -1; }
        .yx-field label { color: var(--descrip-text, #bdbdbd); font-size: 12px; }
        .yx-field input, .yx-field textarea, .yx-field select { width: 100%; min-width: 0; box-sizing: border-box; border: 1px solid var(--border-color, #505050); border-radius: 5px; padding: 9px 10px; background: var(--comfy-input-bg, #151515); color: var(--input-text, #eee); font: inherit; }
        .yx-field textarea { min-height: 78px; resize: vertical; }
        .yx-console-footer { min-height: 64px; display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding: 0 22px; border-top: 1px solid var(--border-color, #424242); }
        .yx-button { min-height: 36px; padding: 0 16px; border: 1px solid var(--border-color, #555); border-radius: 5px; background: var(--comfy-input-bg, #333); color: var(--input-text, #eee); cursor: pointer; font: inherit; }
        .yx-button.primary { border-color: #4c8d68; background: #327451; color: #fff; }
        .yx-button:disabled { opacity: .55; cursor: wait; }
        .yx-preset-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
        .yx-preset-card { position: relative; min-height: 128px; padding: 16px; border: 1px solid var(--border-color, #494949); border-radius: 7px; background: var(--comfy-input-bg, #292929); cursor: pointer; color: inherit; text-align: left; }
        .yx-preset-card:hover, .yx-preset-card:focus-visible { border-color: #5d9b76; outline: none; }
        .yx-preset-card.active-preset { border-color: #4c8d68; background: rgba(50,116,81,0.18); }
        .yx-preset-card h3 { max-width: calc(100% - 72px); margin: 0 0 8px; overflow-wrap: anywhere; font-size: 14px; letter-spacing: 0; }
        .yx-preset-card p { min-height: 34px; margin: 0 0 12px; color: var(--descrip-text, #aaa); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
        .yx-preset-meta { color: var(--descrip-text, #999); font-size: 11px; }
        .yx-card-actions { position: absolute; top: 10px; right: 10px; display: flex; gap: 4px; }
        .yx-icon-button { width: 30px; height: 30px; display: inline-grid; place-items: center; border: 0; border-radius: 5px; background: transparent; color: var(--descrip-text, #bbb); cursor: pointer; }
        .yx-icon-button:hover { background: rgba(255,255,255,.09); color: var(--input-text, #fff); }
        .yx-empty, .yx-error { padding: 50px 16px; text-align: center; color: var(--descrip-text, #aaa); }
        .yx-error { color: #e07b7b; }

        /* 工作流预设专用样式 */
        .yx-wp-node { padding: 14px 0; border-top: 1px solid var(--border-color, #3e3e3e); }
        .yx-wp-node:first-of-type { border-top: 0; }
        .yx-wp-node-title { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
        .yx-wp-node-title strong { min-width: 0; overflow-wrap: anywhere; font-size: 14px; }
        .yx-wp-node-title span { flex: 0 0 auto; color: var(--descrip-text, #929292); font-size: 11px; }
        .yx-wp-fields { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 7px 14px; }
        .yx-wp-field { min-width: 0; display: grid; grid-template-columns: 18px minmax(0,1fr); align-items: center; gap: 8px; min-height: 30px; color: var(--input-text, #ddd); font-size: 13px; cursor: pointer; }
        .yx-wp-field span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .yx-wp-field input { margin: 0; accent-color: #4e9b6d; }
        .yx-wp-warning { margin: 0 0 14px; border-left: 3px solid #c28b42; padding: 9px 11px; background: rgba(194,139,66,.09); color: #ddb77c; font-size: 12px; line-height: 1.5; }

        @media (max-width: 680px) {
            .yx-console-overlay { padding: 10px; }
            .yx-console { height: 94vh; grid-template-columns: 1fr; grid-template-rows: auto minmax(0,1fr); }
            .yx-console-nav { flex-direction: row; align-items: center; gap: 8px; padding: 10px; border-right: 0; border-bottom: 1px solid var(--border-color, #424242); }
            .yx-console-brand { margin: 0 8px 0 2px; white-space: nowrap; }
            .yx-console-nav button { width: auto; }
            .yx-form { grid-template-columns: 1fr; }
            .yx-field.full { grid-column: auto; }
            .yx-wp-fields { grid-template-columns: 1fr; }
        }
    `;
    document.head.append(style);
}

async function request(path = "", options = {}) {
    const response = await api.fetchApi(`${API_PATH}${path}`, {
        headers: { "Content-Type": "application/json", ...(options.headers || {}) },
        ...options,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `请求失败 (${response.status})`);
    return body;
}

function widget(node, name) {
    const direct = node?.widgets?.find((item) => item.name === name);
    if (direct || name !== "control_after_generate") return direct;
    return widget(node, "seed")?.linkedWidgets?.find((item) => item.name === name);
}

function comboValues(node, name, fallback) {
    const values = widget(node, name)?.options?.values;
    const resolved = typeof values === "function" ? values() : values;
    return Array.isArray(resolved) && resolved.length ? resolved : [fallback];
}

function readNodeParams(node) {
    const result = {};
    for (const name of Object.keys(PARAM_LABELS)) {
        const source = widget(node, name);
        if (source) {
            result[name] = source.value;
        } else if (name === "control_after_generate") {
            result[name] = widget(node, "seed")?.options?.control_after_generate || "fixed";
        } else {
            throw new Error(`节点缺少参数：${PARAM_LABELS[name]}`);
        }
    }
    return result;
}

function applyNodeParams(node, params) {
    for (const name of Object.keys(PARAM_LABELS)) {
        const target = widget(node, name);
        if (!target && name === "control_after_generate") {
            const seedWidget = widget(node, "seed");
            if (seedWidget?.options && params[name] !== undefined) {
                seedWidget.options.control_after_generate = params[name];
            }
            continue;
        }
        if (!target || params[name] === undefined) continue;
        target.value = params[name];
        target.callback?.(params[name], app.canvas, node);
    }
    node.setDirtyCanvas?.(true, true);
}

function inputField(name, label, value, options = {}) {
    const wrapper = element("div", `yx-field${options.full ? " full" : ""}`);
    const labelElement = element("label", "", label);
    labelElement.htmlFor = `yx-field-${name}`;
    let control;
    if (options.values) {
        control = element("select");
        for (const entry of options.values) {
            const [itemValue, itemLabel] = Array.isArray(entry) ? entry : [entry, entry];
            const option = element("option", "", itemLabel);
            option.value = itemValue;
            option.selected = itemValue === value;
            control.append(option);
        }
    } else if (options.multiline) {
        control = element("textarea");
        control.value = value ?? "";
    } else {
        control = element("input");
        control.type = options.type || "text";
        control.value = value ?? "";
        if (options.min !== undefined) control.min = options.min;
        if (options.max !== undefined) control.max = options.max;
        if (options.step !== undefined) control.step = options.step;
    }
    control.id = `yx-field-${name}`;
    control.name = name;
    if (options.required) control.required = true;
    wrapper.append(labelElement, control);
    return wrapper;
}

class YXNodeConsole {
    constructor() {
        this.overlay = null;
        this.node = null;
        this.workflowNode = null;
        this.currentTab = "sampler"; // "sampler" | "workflow"
        this.presets = [];
        this.host = null;
        this.hostPosition = "";
        this.hostPositionChanged = false;
        this.keyHandler = (event) => {
            if (event.key === "Escape") this.close();
        };
    }

    findWorkflowNode() {
        if (this.workflowNode && this.workflowNode.graph) return this.workflowNode;
        const graph = app.canvas?.graph;
        return graph?._nodes?.find((n) => n.type === "WorkflowPresets") || null;
    }

    async open(mode = "sampler", node = null, extra = null) {
        installStyles();
        this.close();

        if (mode === "workflow" || node?.type === "WorkflowPresets") {
            this.currentTab = "workflow";
            this.workflowNode = (node?.type === "WorkflowPresets" ? node : null) || this.findWorkflowNode();
        } else {
            this.currentTab = "sampler";
            this.node = node;
        }

        this.buildShell();

        if (this.currentTab === "workflow") {
            if (extra?.editPreset) {
                this.renderWorkflowEditor(this.workflowNode, extra.editPreset);
            } else if (extra?.create) {
                this.renderWorkflowEditor(this.workflowNode, null);
            } else {
                this.renderWorkflowPresets();
            }
        } else {
            if (mode === "create") this.renderEditor();
            else await this.renderPresets();
        }
    }

    openWorkflow(node = null, preset = null) {
        return this.open("workflow", node, preset ? { editPreset: preset } : null);
    }

    buildShell() {
        this.overlay = element("div", "yx-console-overlay");
        this.overlay.addEventListener("mousedown", (event) => {
            if (event.target === this.overlay) this.close();
        });
        const panel = element("section", "yx-console");
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-modal", "true");

        this.nav = element("nav", "yx-console-nav");
        this.nav.append(element("div", "yx-console-brand", "YXNode 控制台"));

        this.samplerNavBtn = element(
            "button",
            this.currentTab === "sampler" ? "active" : "",
            "采样器预设",
        );
        this.samplerNavBtn.type = "button";
        this.samplerNavBtn.addEventListener("click", () => {
            this.currentTab = "sampler";
            this.updateNavActive();
            this.renderPresets();
        });

        this.workflowNavBtn = element(
            "button",
            this.currentTab === "workflow" ? "active" : "",
            "工作流预设",
        );
        this.workflowNavBtn.type = "button";
        this.workflowNavBtn.addEventListener("click", () => {
            this.currentTab = "workflow";
            this.workflowNode = this.findWorkflowNode();
            this.updateNavActive();
            this.renderWorkflowPresets();
        });

        this.nav.append(this.samplerNavBtn, this.workflowNavBtn);
        this.main = element("div", "yx-console-main");
        panel.append(this.nav, this.main);
        this.overlay.append(panel);
        this.overlay.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });

        const canvasElement = app.canvas?.canvas;
        this.host = canvasElement?.closest(".graph-canvas-container") || canvasElement?.parentElement || document.body;
        if (this.host !== document.body && getComputedStyle(this.host).position === "static") {
            this.hostPosition = this.host.style.position;
            this.host.style.position = "relative";
            this.hostPositionChanged = true;
        }
        this.host.append(this.overlay);
        document.addEventListener("keydown", this.keyHandler);
    }

    updateNavActive() {
        this.samplerNavBtn.className = this.currentTab === "sampler" ? "active" : "";
        this.workflowNavBtn.className = this.currentTab === "workflow" ? "active" : "";
    }

    setFrame(title) {
        this.main.replaceChildren();
        const header = element("header", "yx-console-header");
        header.append(element("h2", "yx-console-title", title));
        header.append(iconButton("pi-times", "关闭", () => this.close()));
        this.content = element("div", "yx-console-content");
        this.footer = element("footer", "yx-console-footer");
        this.main.append(header, this.content, this.footer);
    }

    /* ================= 采样器预设页面 ================= */

    async renderPresets() {
        this.setFrame("采样器预设");
        this.content.append(element("div", "yx-empty", "正在加载…"));
        const createButton = element("button", "yx-button primary", "创建采样器预设");
        createButton.type = "button";
        createButton.addEventListener("click", () => this.renderEditor());
        this.footer.append(createButton);
        try {
            this.presets = (await request()).presets || [];
            this.content.replaceChildren();
            if (!this.presets.length) {
                this.content.append(element("div", "yx-empty", "暂无采样器预设"));
                return;
            }
            const grid = element("div", "yx-preset-grid");
            for (const preset of this.presets) grid.append(this.presetCard(preset));
            this.content.append(grid);
        } catch (error) {
            this.content.replaceChildren(element("div", "yx-error", error.message));
        }
    }

    presetCard(preset) {
        const card = element("div", "yx-preset-card");
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.append(element("h3", "", preset.name));
        card.append(element("p", "", preset.note || "无备注"));
        const params = preset.params;
        card.append(element("div", "yx-preset-meta", `${params.steps} 步 · CFG ${params.cfg} · ${params.sampler_name}`));
        const applyPreset = () => {
            if (!this.node) {
                window.alert("请先从具体采样器节点打开控制台以应用参数。");
                return;
            }
            applyNodeParams(this.node, params);
            this.close();
        };
        card.addEventListener("click", applyPreset);
        card.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                applyPreset();
            }
        });
        const actions = element("div", "yx-card-actions");
        actions.append(
            iconButton("pi-pencil", "编辑预设", (event) => {
                event.stopPropagation();
                this.renderEditor(preset);
            }),
            iconButton("pi-trash", "删除预设", async (event) => {
                event.stopPropagation();
                if (!window.confirm(`删除预设“${preset.name}”？`)) return;
                try {
                    await request(`/${encodeURIComponent(preset.id)}`, { method: "DELETE" });
                    await this.renderPresets();
                } catch (error) {
                    window.alert(error.message);
                }
            }),
        );
        card.append(actions);
        return card;
    }

    renderEditor(preset = null) {
        this.setFrame(preset ? "编辑采样器预设" : "创建采样器预设");
        const params = preset?.params || (this.node ? readNodeParams(this.node) : {
            seed: 0,
            control_after_generate: "fixed",
            steps: 20,
            cfg: 8.0,
            sampler_name: "euler",
            scheduler: "normal",
            denoise: 1.0,
        });
        const form = element("form", "yx-form");
        form.append(
            inputField("name", "预设名称", preset?.name || "", { required: true, full: true }),
            inputField("note", "备注（可选）", preset?.note || "", { multiline: true, full: true }),
            inputField("seed", "种子", params.seed, { type: "number", min: 0, max: 18446744073709551615, step: 1 }),
            inputField("control_after_generate", "生成后控制", params.control_after_generate, { values: BEHAVIORS }),
            inputField("steps", "步数", params.steps, { type: "number", min: 1, max: 10000, step: 1 }),
            inputField("cfg", "CFG", params.cfg, { type: "number", min: 0, max: 100, step: 0.1 }),
            inputField("sampler_name", "采样器名称", params.sampler_name, { values: comboValues(this.node, "sampler_name", params.sampler_name) }),
            inputField("scheduler", "调度器", params.scheduler, { values: comboValues(this.node, "scheduler", params.scheduler) }),
            inputField("denoise", "降噪", params.denoise, { type: "number", min: 0, max: 1, step: 0.01 }),
        );
        this.content.append(form);
        const cancel = element("button", "yx-button", "取消");
        cancel.type = "button";
        cancel.addEventListener("click", () => this.renderPresets());
        const save = element("button", "yx-button primary", "保存");
        save.type = "button";
        save.addEventListener("click", () => form.requestSubmit());
        this.footer.append(cancel, save);
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            const values = new FormData(form);
            const payload = {
                name: values.get("name"),
                note: values.get("note"),
                params: {
                    seed: Number(values.get("seed")),
                    control_after_generate: values.get("control_after_generate"),
                    steps: Number(values.get("steps")),
                    cfg: Number(values.get("cfg")),
                    sampler_name: values.get("sampler_name"),
                    scheduler: values.get("scheduler"),
                    denoise: Number(values.get("denoise")),
                },
            };
            save.disabled = true;
            try {
                await request(preset ? `/${encodeURIComponent(preset.id)}` : "", {
                    method: preset ? "PUT" : "POST",
                    body: JSON.stringify(payload),
                });
                await this.renderPresets();
            } catch (error) {
                window.alert(error.message);
                save.disabled = false;
            }
        });
        form.querySelector("input")?.focus();
    }

    /* ================= 工作流预设页面 ================= */

    renderWorkflowPresets() {
        this.setFrame("工作流预设");
        const controller = this.workflowNode || this.findWorkflowNode();
        if (!controller) {
            this.content.replaceChildren(
                element("div", "yx-empty", "未检测到工作流预设节点 (WorkflowPresets)。请先在画布中添加该节点。"),
            );
            return;
        }

        const state = ensureWorkflowState(controller);
        const createBtn = element("button", "yx-button primary", "新建工作流预设");
        createBtn.type = "button";
        createBtn.addEventListener("click", () => {
            try {
                this.renderWorkflowEditor(controller);
            } catch (err) {
                window.alert(err.message);
            }
        });
        this.footer.append(createBtn);

        if (!state.presets.length) {
            this.content.replaceChildren(element("div", "yx-empty", "暂无工作流预设，点击下方按钮新建"));
            return;
        }

        const grid = element("div", "yx-preset-grid");
        for (const preset of state.presets) {
            grid.append(this.workflowPresetCard(controller, preset, state.activeName === preset.name));
        }
        this.content.replaceChildren(grid);
    }

    workflowPresetCard(controller, preset, isActive) {
        const card = element("div", `yx-preset-card${isActive ? " active-preset" : ""}`);
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.append(element("h3", "", preset.name));

        const targetCount = preset.targets?.length || 0;
        const paramCount = (preset.targets || []).reduce((acc, t) => acc + (t.widgets?.length || 0), 0);
        card.append(element("p", "", `包含 ${targetCount} 个节点，共 ${paramCount} 项参数`));
        card.append(element("div", "yx-preset-meta", isActive ? "● 当前激活预设" : "点击应用到当前画布"));

        const applyAction = async () => {
            setWorkflowActivePreset(controller, preset.name);
            try {
                await applyWorkflowPreset(controller);
                this.renderWorkflowPresets();
            } catch (error) {
                window.alert(error.message);
            }
        };

        card.addEventListener("click", applyAction);
        card.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                applyAction();
            }
        });

        const actions = element("div", "yx-card-actions");
        actions.append(
            iconButton("pi-sync", "从当前画布更新此预设值", (event) => {
                event.stopPropagation();
                setWorkflowActivePreset(controller, preset.name);
                try {
                    updateWorkflowPresetValues(controller);
                    window.alert(`预设“${preset.name}”已成功按画布当前值更新！`);
                    this.renderWorkflowPresets();
                } catch (err) {
                    window.alert(err.message);
                }
            }),
            iconButton("pi-pencil", "配置预设参数", (event) => {
                event.stopPropagation();
                this.renderWorkflowEditor(controller, preset);
            }),
            iconButton("pi-trash", "删除预设", (event) => {
                event.stopPropagation();
                setWorkflowActivePreset(controller, preset.name);
                try {
                    removeWorkflowPreset(controller);
                    this.renderWorkflowPresets();
                } catch (err) {
                    window.alert(err.message);
                }
            }),
        );
        card.append(actions);
        return card;
    }

    renderWorkflowEditor(controller, preset = null) {
        this.setFrame(preset ? `配置预设：${preset.name}` : "新建工作流预设");
        const selected = selectedNodes(controller);
        if (!preset && !selected.length) {
            throw new Error("请先在画布上框选至少一个包含可调参数的目标节点。");
        }

        const candidates = new Map();
        const missingTargets = [];
        for (const target of preset?.targets || []) {
            const node = getNodeById(controller.graph, target.nodeId);
            if (node && String(node.type || "") === String(target.nodeType || "")) {
                candidates.set(String(node.id), node);
            } else {
                missingTargets.push(target.nodeTitle || target.nodeId);
            }
        }
        for (const node of selected) candidates.set(String(node.id), node);

        const nameField = element("div", "yx-field full");
        const nameLabel = element("label", "", "预设名称");
        nameLabel.htmlFor = "yx-wp-name-input";
        const nameInput = element("input");
        nameInput.id = "yx-wp-name-input";
        nameInput.type = "text";
        nameInput.maxLength = 80;
        nameInput.value = preset?.name || "";
        nameField.append(nameLabel, nameInput);
        this.content.append(nameField);

        if (missingTargets.length) {
            this.content.append(
                element(
                    "p",
                    "yx-wp-warning",
                    `以下目标已不存在，保存后会从预设移除：${missingTargets.join("、")}`,
                ),
            );
        }

        const existingByNode = new Map(
            (preset?.targets || []).map((target) => [
                String(target.nodeId),
                new Set((target.widgets || []).map((w) => w.key || w.name)),
            ]),
        );

        const rows = [];
        for (const node of candidates.values()) {
            const descriptors = collectEditableWidgets(node);
            if (!descriptors.length) continue;
            const section = element("section", "yx-wp-node");
            const title = element("div", "yx-wp-node-title");
            title.append(
                element("strong", "", nodeTitle(node)),
                element("span", "", `${node.type} · #${node.id}`),
            );
            section.append(title);
            const fields = element("div", "yx-wp-fields");
            const existingKeys = existingByNode.get(String(node.id));
            for (const descriptor of descriptors) {
                const label = element("label", "yx-wp-field");
                const checkbox = element("input");
                checkbox.type = "checkbox";
                checkbox.checked = existingKeys ? existingKeys.has(descriptor.key) : true;
                const display = descriptor.ownerName
                    ? `${descriptor.label} (${descriptor.ownerName})`
                    : descriptor.label;
                label.append(checkbox, element("span", "", display));
                label.title = `${descriptor.name}: ${String(descriptor.widget.value)}`;
                fields.append(label);
                rows.push({ node, descriptor, checkbox });
            }
            section.append(fields);
            this.content.append(section);
        }

        if (!rows.length) {
            this.content.append(element("div", "yx-empty", "所选节点没有可直接调节的参数。"));
        }

        const cancel = element("button", "yx-button", "取消");
        cancel.type = "button";
        cancel.addEventListener("click", () => this.renderWorkflowPresets());

        const save = element("button", "yx-button primary", "保存预设");
        save.type = "button";
        save.addEventListener("click", () => {
            try {
                const name = nameInput.value.trim();
                if (!name) throw new Error("预设名称不能为空。");
                const state = ensureWorkflowState(controller);
                const collision = state.presets.find((item) => item.name === name && item !== preset);
                if (collision) throw new Error("已经存在同名预设。");
                const chosen = rows.filter((row) => row.checkbox.checked);
                if (!chosen.length) throw new Error("请至少勾选一个参数。");

                const grouped = new Map();
                for (const row of chosen) {
                    const key = String(row.node.id);
                    if (!grouped.has(key)) grouped.set(key, { node: row.node, descriptors: [] });
                    grouped.get(key).descriptors.push(row.descriptor);
                }
                const targets = [...grouped.values()].map(({ node, descriptors }) =>
                    makeTarget(node, descriptors),
                );

                runGraphChange(controller, () => {
                    if (preset) {
                        preset.name = name;
                        preset.targets = targets;
                    } else {
                        state.presets.push({ name, targets });
                    }
                    state.activeName = name;
                });
                this.renderWorkflowPresets();
            } catch (error) {
                window.alert(error.message);
            }
        });

        this.footer.append(cancel, save);
        setTimeout(() => nameInput.focus(), 0);
    }

    close() {
        document.removeEventListener("keydown", this.keyHandler);
        this.overlay?.remove();
        this.overlay = null;
        if (this.host && this.host !== document.body && this.hostPositionChanged) {
            this.host.style.position = this.hostPosition;
        }
        this.host = null;
        this.hostPosition = "";
        this.hostPositionChanged = false;
    }
}

export const yxNodeConsole = new YXNodeConsole();
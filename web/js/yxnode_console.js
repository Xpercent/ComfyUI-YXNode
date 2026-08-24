const { api } = window.comfyAPI.api;
const { app } = window.comfyAPI.app;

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
        .yx-console { width: min(920px, 96vw); height: min(650px, 88vh); display: grid; grid-template-columns: 188px minmax(0,1fr); overflow: hidden; border: 1px solid var(--border-color, #454545); border-radius: 8px; background: var(--comfy-menu-bg, #202020); box-shadow: 0 24px 70px rgba(0,0,0,.42); }
        .yx-console-nav { padding: 20px 12px; border-right: 1px solid var(--border-color, #424242); background: rgba(255,255,255,.025); }
        .yx-console-brand { margin: 0 10px 22px; color: var(--input-text, #f1f1f1); font-size: 15px; font-weight: 700; }
        .yx-console-nav button { width: 100%; min-height: 38px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--descrip-text, #b7b7b7); text-align: left; cursor: pointer; }
        .yx-console-nav button.active { background: var(--comfy-input-bg, #343434); color: var(--input-text, #fff); }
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
        .yx-button { min-height: 36px; padding: 0 16px; border: 1px solid var(--border-color, #555); border-radius: 5px; background: var(--comfy-input-bg, #333); color: var(--input-text, #eee); cursor: pointer; }
        .yx-button.primary { border-color: #4c8d68; background: #327451; color: #fff; }
        .yx-button:disabled { opacity: .55; cursor: wait; }
        .yx-preset-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
        .yx-preset-card { position: relative; min-height: 128px; padding: 16px; border: 1px solid var(--border-color, #494949); border-radius: 7px; background: var(--comfy-input-bg, #292929); cursor: pointer; color: inherit; text-align: left; }
        .yx-preset-card:hover, .yx-preset-card:focus-visible { border-color: #5d9b76; outline: none; }
        .yx-preset-card h3 { max-width: calc(100% - 68px); margin: 0 0 8px; overflow-wrap: anywhere; font-size: 14px; letter-spacing: 0; }
        .yx-preset-card p { min-height: 34px; margin: 0 0 12px; color: var(--descrip-text, #aaa); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
        .yx-preset-meta { color: var(--descrip-text, #999); font-size: 11px; }
        .yx-card-actions { position: absolute; top: 10px; right: 10px; display: flex; gap: 4px; }
        .yx-icon-button { width: 30px; height: 30px; display: inline-grid; place-items: center; border: 0; border-radius: 5px; background: transparent; color: var(--descrip-text, #bbb); cursor: pointer; }
        .yx-icon-button:hover { background: rgba(255,255,255,.09); color: var(--input-text, #fff); }
        .yx-empty, .yx-error { padding: 50px 16px; text-align: center; color: var(--descrip-text, #aaa); }
        .yx-error { color: #e07b7b; }
        @media (max-width: 680px) { .yx-console-overlay { padding: 10px; } .yx-console { height: 94vh; grid-template-columns: 1fr; grid-template-rows: auto minmax(0,1fr); } .yx-console-nav { display: flex; align-items: center; gap: 10px; padding: 10px; border-right: 0; border-bottom: 1px solid var(--border-color, #424242); } .yx-console-brand { margin: 0 8px 0 2px; white-space: nowrap; } .yx-console-nav button { width: auto; } .yx-form { grid-template-columns: 1fr; } .yx-field.full { grid-column: auto; } }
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
        this.mode = "apply";
        this.presets = [];
        this.host = null;
        this.hostPosition = "";
        this.hostPositionChanged = false;
        this.keyHandler = (event) => {
            if (event.key === "Escape") this.close();
        };
    }

    async open(mode, node) {
        installStyles();
        this.close();
        this.node = node;
        this.mode = mode;
        this.buildShell();
        if (mode === "create") this.renderEditor();
        else await this.renderPresets();
    }

    buildShell() {
        this.overlay = element("div", "yx-console-overlay");
        this.overlay.addEventListener("mousedown", (event) => {
            if (event.target === this.overlay) this.close();
        });
        const panel = element("section", "yx-console");
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-modal", "true");
        const nav = element("nav", "yx-console-nav");
        nav.append(element("div", "yx-console-brand", "YXNode 控制台"));
        const samplerNav = element("button", "active", "采样器预设");
        samplerNav.type = "button";
        samplerNav.addEventListener("click", () => this.renderPresets());
        nav.append(samplerNav);
        this.main = element("div", "yx-console-main");
        panel.append(nav, this.main);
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

    setFrame(title) {
        this.main.replaceChildren();
        const header = element("header", "yx-console-header");
        header.append(element("h2", "yx-console-title", title));
        header.append(iconButton("pi-times", "关闭", () => this.close()));
        this.content = element("div", "yx-console-content");
        this.footer = element("footer", "yx-console-footer");
        this.main.append(header, this.content, this.footer);
    }

    async renderPresets() {
        this.setFrame("采样器预设");
        this.content.append(element("div", "yx-empty", "正在加载…"));
        const createButton = element("button", "yx-button primary", "创建预设");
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
        const params = preset?.params || readNodeParams(this.node);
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
        cancel.addEventListener("click", () => preset || this.mode === "apply" ? this.renderPresets() : this.close());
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
                if (this.mode === "create" && !preset) this.close();
                else await this.renderPresets();
            } catch (error) {
                window.alert(error.message);
                save.disabled = false;
            }
        });
        form.querySelector("input")?.focus();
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

const { app } = window.comfyAPI.app;

import {
    ensureState as ensureWorkflowState,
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

async function copyText(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return;
        }
    } catch (error) {
        // Fall through for browsers that block Clipboard API on non-secure origins.
    }
    const textarea = element("textarea");
    textarea.value = text;
    textarea.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    if (!copied) throw new Error("Copy failed");
}

function installStyles() {
    if (document.getElementById("yxnode-console-styles")) return;
    const style = element("style");
    style.id = "yxnode-console-styles";
    style.textContent = `
        .yx-console-overlay { position: absolute; inset: 0; z-index: 30; box-sizing: border-box; overflow: hidden; pointer-events: none; font-family: Inter, system-ui, sans-serif; color: var(--input-text, #e8e8e8); }
        .yx-console { position: absolute; width: min(760px, calc(100% - 24px)); height: min(670px, calc(100% - 24px)); min-width: min(360px, calc(100% - 16px)); min-height: min(260px, calc(100% - 16px)); max-width: calc(100% - 16px); max-height: calc(100% - 16px); overflow: hidden; resize: both; pointer-events: auto; border: 1px solid var(--border-color, #454545); border-radius: 8px; background: var(--comfy-menu-bg, #202020); box-shadow: 0 18px 54px rgba(0,0,0,.48); }
        .yx-console-main { width: 100%; height: 100%; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
        .yx-console-header { min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 22px; border-bottom: 1px solid var(--border-color, #424242); cursor: grab; user-select: none; touch-action: none; }
        .yx-console-header.dragging { cursor: grabbing; }
        .yx-console-title { margin: 0; font-size: 17px; letter-spacing: 0; }
        .yx-console-content { min-width: 0; min-height: 0; flex: 1 1 auto; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; padding: 22px; }
        .yx-preset-details { max-width: 620px; display: grid; gap: 16px; margin-bottom: 16px; }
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

        .yx-wp-node { padding: 16px 0; border-top: 1px solid var(--border-color, #3e3e3e); }
        .yx-wp-node:first-of-type { border-top: 0; }
        .yx-wp-node-title { display: flex; align-items: baseline; gap: 8px; margin-bottom: 12px; }
        .yx-wp-node-title strong { min-width: 0; overflow-wrap: anywhere; font-size: 14px; }
        .yx-wp-node-title span { flex: 0 0 auto; color: var(--descrip-text, #929292); font-size: 11px; }
        .yx-wp-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px,1fr)); gap: 8px; }
        .yx-wp-field { width: 100%; min-width: 0; display: grid; grid-template-columns: minmax(0,1fr) minmax(60px,.7fr); align-items: center; gap: 12px; min-height: 40px; box-sizing: border-box; padding: 7px 10px; border: 1px solid var(--border-color, #3e3e3e); border-radius: 5px; background: var(--comfy-input-bg, #191919); color: var(--input-text, #ddd); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
        .yx-wp-field:hover, .yx-wp-field:focus-visible { border-color: #666; outline: none; }
        .yx-wp-field.copied { border-color: #4e9b6d; }
        .yx-wp-field span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .yx-wp-field-value { color: var(--descrip-text, #999); text-align: right; }
        .yx-wp-warning { margin: 0 0 14px; border-left: 3px solid #c28b42; padding: 9px 11px; background: rgba(194,139,66,.09); color: #ddb77c; font-size: 12px; line-height: 1.5; }

        @media (max-width: 680px) {
            .yx-console { width: calc(100% - 16px); height: calc(100% - 16px); }
            .yx-form { grid-template-columns: 1fr; }
            .yx-field.full { grid-column: auto; }
            .yx-wp-fields { grid-template-columns: 1fr; }
        }
    `;
    document.head.append(style);
}

class YXNodeConsole {
    constructor() {
        this.overlay = null;
        this.graph = null;
        this.host = null;
        this.hostPosition = "";
        this.hostPositionChanged = false;
        this.panelPosition = null;
        this.dragCleanup = null;
        this.keyHandler = (event) => {
            if (event.key === "Escape") this.close();
        };
        this.resizeHandler = () => this.positionPanel();
    }

    open(extra = null) {
        installStyles();
        this.close();
        this.graph = app.canvas?.graph || app.graph;
        this.buildShell();

        if (extra?.editPreset) {
            this.renderWorkflowEditor(this.graph, extra.editPreset);
        } else if (extra?.create) {
            this.renderWorkflowEditor(this.graph, null);
        } else {
            this.renderWorkflowPresets();
        }
    }

    buildShell() {
        this.overlay = element("div", "yx-console-overlay");
        this.panel = element("section", "yx-console");
        this.panel.setAttribute("role", "dialog");

        this.main = element("div", "yx-console-main");
        this.panel.append(this.main);
        this.overlay.append(this.panel);
        this.panel.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });

        const canvasElement = app.canvas?.canvas;
        this.host = canvasElement?.closest(".graph-canvas-container") || canvasElement?.parentElement || document.body;
        if (this.host !== document.body && getComputedStyle(this.host).position === "static") {
            this.hostPosition = this.host.style.position;
            this.host.style.position = "relative";
            this.hostPositionChanged = true;
        }
        this.host.append(this.overlay);
        requestAnimationFrame(() => this.positionPanel());
        document.addEventListener("keydown", this.keyHandler);
        window.addEventListener("resize", this.resizeHandler);
    }

    positionPanel(left = null, top = null) {
        if (!this.panel || !this.overlay) return;
        const margin = 8;
        const maxLeft = Math.max(margin, this.overlay.clientWidth - this.panel.offsetWidth - margin);
        const maxTop = Math.max(margin, this.overlay.clientHeight - this.panel.offsetHeight - margin);
        const saved = this.panelPosition;
        const nextLeft = left ?? saved?.left ?? (this.overlay.clientWidth - this.panel.offsetWidth) / 2;
        const nextTop = top ?? saved?.top ?? (this.overlay.clientHeight - this.panel.offsetHeight) / 2;
        this.panelPosition = {
            left: Math.min(maxLeft, Math.max(margin, nextLeft)),
            top: Math.min(maxTop, Math.max(margin, nextTop)),
        };
        this.panel.style.left = `${this.panelPosition.left}px`;
        this.panel.style.top = `${this.panelPosition.top}px`;
    }

    makeDraggable(header) {
        header.addEventListener("pointerdown", (event) => {
            if (event.button !== 0 || event.target.closest("button")) return;
            event.preventDefault();
            const overlayRect = this.overlay.getBoundingClientRect();
            const panelRect = this.panel.getBoundingClientRect();
            const startLeft = panelRect.left - overlayRect.left;
            const startTop = panelRect.top - overlayRect.top;
            const startX = event.clientX;
            const startY = event.clientY;
            header.classList.add("dragging");

            const move = (moveEvent) => {
                moveEvent.preventDefault();
                this.positionPanel(
                    startLeft + moveEvent.clientX - startX,
                    startTop + moveEvent.clientY - startY,
                );
            };
            const stop = () => {
                header.classList.remove("dragging");
                document.removeEventListener("pointermove", move);
                document.removeEventListener("pointerup", stop);
                document.removeEventListener("pointercancel", stop);
                this.dragCleanup = null;
            };
            this.dragCleanup?.();
            this.dragCleanup = stop;
            document.addEventListener("pointermove", move, { passive: false });
            document.addEventListener("pointerup", stop);
            document.addEventListener("pointercancel", stop);
        });
    }

    setFrame(title) {
        this.main.replaceChildren();
        const header = element("header", "yx-console-header");
        header.append(element("h2", "yx-console-title", title));
        header.append(iconButton("pi-times", "关闭", () => this.close()));
        this.makeDraggable(header);
        this.content = element("div", "yx-console-content");
        this.footer = element("footer", "yx-console-footer");
        this.main.append(header, this.content, this.footer);
    }

    renderWorkflowPresets() {
        this.setFrame("工作流预设");
        const graph = this.graph || app.canvas?.graph || app.graph;
        if (!graph) {
            this.content.replaceChildren(
                element("div", "yx-empty", "当前没有可用的工作流。"),
            );
            return;
        }

        const state = ensureWorkflowState(graph);
        const createBtn = element("button", "yx-button primary", "新建工作流预设");
        createBtn.type = "button";
        createBtn.addEventListener("click", () => {
            try {
                this.renderWorkflowEditor(graph);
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
        const sortedPresets = [...state.presets].sort((left, right) =>
            String(left.name || "").localeCompare(String(right.name || ""), undefined, {
                sensitivity: "base",
                numeric: true,
            }),
        );
        for (const preset of sortedPresets) {
            grid.append(this.workflowPresetCard(graph, preset, state.activeName === preset.name));
        }
        this.content.replaceChildren(grid);
    }

    workflowPresetCard(graph, preset, isActive) {
        const card = element("div", `yx-preset-card${isActive ? " active-preset" : ""}`);
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.append(element("h3", "", preset.name));

        const targetCount = preset.targets?.length || 0;
        const paramCount = (preset.targets || []).reduce((acc, t) => acc + (t.widgets?.length || 0), 0);
        if (preset.note) card.append(element("p", "", preset.note));
        card.append(
            element(
                "div",
                "yx-preset-meta",
                `包含 ${targetCount} 个节点，共 ${paramCount} 项参数 · ${isActive ? "当前激活预设" : "点击应用"}`,
            ),
        );

        const applyAction = async () => {
            try {
                await applyWorkflowPreset(graph, preset);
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
                try {
                    updateWorkflowPresetValues(graph, preset);
                    window.alert(`预设“${preset.name}”已成功按画布当前值更新！`);
                    this.renderWorkflowPresets();
                } catch (err) {
                    window.alert(err.message);
                }
            }),
            iconButton("pi-pencil", "配置预设参数", (event) => {
                event.stopPropagation();
                this.renderWorkflowEditor(graph, preset);
            }),
            iconButton("pi-trash", "删除预设", (event) => {
                event.stopPropagation();
                try {
                    removeWorkflowPreset(graph, preset);
                    this.renderWorkflowPresets();
                } catch (err) {
                    window.alert(err.message);
                }
            }),
        );
        card.append(actions);
        return card;
    }

    renderWorkflowEditor(graph, preset = null) {
        const selected = selectedNodes(graph);
        if (!preset && !selected.length) {
            throw new Error("请先在画布上框选至少一个包含可调参数的目标节点。");
        }
        this.setFrame(preset ? `配置预设：${preset.name}` : "新建工作流预设");

        const candidates = new Map();
        const missingTargets = [];
        for (const target of preset?.targets || []) {
            const node = getNodeById(graph, target.nodeId);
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

        const noteField = element("div", "yx-field full");
        const noteLabel = element("label", "", "备注");
        noteLabel.htmlFor = "yx-wp-note-input";
        const noteInput = element("textarea");
        noteInput.id = "yx-wp-note-input";
        noteInput.maxLength = 500;
        noteInput.value = preset?.note || "";
        noteField.append(noteLabel, noteInput);
        const details = element("div", "yx-preset-details");
        details.append(nameField, noteField);
        this.content.append(details);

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
                new Map((target.widgets || []).map((widget) => [widget.key || widget.name, widget])),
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
                element("span", "", `${node.type} #${node.id}`),
            );
            section.append(title);
            const fields = element("div", "yx-wp-fields");
            const existingWidgets = existingByNode.get(String(node.id));
            for (const descriptor of descriptors) {
                const field = element("button", "yx-wp-field");
                field.type = "button";
                const storedWidget = existingWidgets?.get(descriptor.key);
                const display = descriptor.ownerName
                    ? `${descriptor.label} (${descriptor.ownerName})`
                    : descriptor.label;
                const value = String(storedWidget ? storedWidget.value : descriptor.widget.value);
                field.append(
                    element("span", "yx-wp-field-name", display),
                    element("span", "yx-wp-field-value", value),
                );
                field.title = `点击复制参数值：${value}`;
                field.addEventListener("click", async () => {
                    try {
                        await copyText(value);
                        field.classList.add("copied");
                        setTimeout(() => field.classList.remove("copied"), 600);
                    } catch (error) {
                        window.alert("复制参数值失败。");
                    }
                });
                fields.append(field);
                rows.push({ node, descriptor, storedWidget });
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
                const note = noteInput.value.trim();
                if (!name) throw new Error("预设名称不能为空。");
                const state = ensureWorkflowState(graph);
                const collision = state.presets.find((item) => item.name === name && item !== preset);
                if (collision) throw new Error("已经存在同名预设。");
                const chosen = rows;
                if (!chosen.length) throw new Error("当前没有可保存的参数。");

                const grouped = new Map();
                for (const row of chosen) {
                    const key = String(row.node.id);
                    if (!grouped.has(key)) grouped.set(key, { node: row.node, rows: [] });
                    grouped.get(key).rows.push(row);
                }
                const targets = [...grouped.values()].map(({ node, rows: targetRows }) => {
                    const target = makeTarget(node, targetRows.map((row) => row.descriptor));
                    target.widgets.forEach((widget, index) => {
                        if (targetRows[index].storedWidget) {
                            widget.value = targetRows[index].storedWidget.value;
                        }
                    });
                    return target;
                });

                runGraphChange(graph, () => {
                    if (preset) {
                        preset.name = name;
                        preset.note = note;
                        preset.targets = targets;
                    } else {
                        state.presets.push({ name, note, targets });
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
        this.dragCleanup?.();
        this.dragCleanup = null;
        document.removeEventListener("keydown", this.keyHandler);
        window.removeEventListener("resize", this.resizeHandler);
        this.overlay?.remove();
        this.overlay = null;
        this.panel = null;
        if (this.host && this.host !== document.body && this.hostPositionChanged) {
            this.host.style.position = this.hostPosition;
        }
        this.host = null;
        this.hostPosition = "";
        this.hostPositionChanged = false;
    }
}

export const yxNodeConsole = new YXNodeConsole();

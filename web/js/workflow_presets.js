const { app } = window.comfyAPI.app;

const NODE_TYPE = "WorkflowPresets";
const STATE_KEY = "yxWorkflowPresets";
const EMPTY_PRESET = "（暂无预设）";
const CONTROL_WIDGET_NAMES = new Set([
    "预设",
    "新建预设",
    "配置预设",
    "更新当前值",
    "应用预设",
    "删除预设",
]);
const UNSUPPORTED_WIDGET_TYPES = new Set([
    "button",
    "converted-widget",
    "image",
    "audio",
    "video",
    "preview",
]);
let selectionBeforePointerDown = null;

function element(tag, className, text) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (text !== undefined) result.textContent = text;
    return result;
}

function installStyles() {
    if (document.getElementById("yx-workflow-preset-styles")) return;
    const style = element("style");
    style.id = "yx-workflow-preset-styles";
    style.textContent = `
        .yx-wp-overlay { position: absolute; inset: 0; z-index: 31; box-sizing: border-box; display: grid; place-items: center; padding: 24px; overflow: hidden; background: rgba(0,0,0,.6); color: var(--input-text, #e8e8e8); font-family: Inter, system-ui, sans-serif; }
        .yx-wp-dialog { width: min(780px, 96vw); max-height: min(760px, 90vh); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--border-color, #4a4a4a); border-radius: 8px; background: var(--comfy-menu-bg, #202020); box-shadow: 0 24px 70px rgba(0,0,0,.45); }
        .yx-wp-header { min-height: 62px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 20px; border-bottom: 1px solid var(--border-color, #424242); }
        .yx-wp-header h2 { margin: 0; font-size: 17px; letter-spacing: 0; }
        .yx-wp-close { width: 34px; height: 34px; border: 0; border-radius: 5px; background: transparent; color: inherit; font-size: 22px; cursor: pointer; }
        .yx-wp-close:hover { background: rgba(255,255,255,.08); }
        .yx-wp-body { min-height: 0; overflow-y: auto; padding: 18px 20px; }
        .yx-wp-name { display: grid; gap: 7px; margin-bottom: 18px; }
        .yx-wp-name label, .yx-wp-muted { color: var(--descrip-text, #aaa); font-size: 12px; }
        .yx-wp-name input { min-height: 38px; box-sizing: border-box; border: 1px solid var(--border-color, #505050); border-radius: 5px; padding: 0 10px; background: var(--comfy-input-bg, #151515); color: inherit; font: inherit; }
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
        .yx-wp-empty { padding: 38px 10px; text-align: center; color: var(--descrip-text, #aaa); }
        .yx-wp-footer { min-height: 62px; display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding: 0 20px; border-top: 1px solid var(--border-color, #424242); }
        .yx-wp-button { min-height: 36px; padding: 0 16px; border: 1px solid var(--border-color, #555); border-radius: 5px; background: var(--comfy-input-bg, #333); color: inherit; cursor: pointer; }
        .yx-wp-button.primary { border-color: #4d8965; background: #327451; color: #fff; }
        @media (max-width: 620px) { .yx-wp-overlay { padding: 10px; } .yx-wp-dialog { max-height: 94vh; } .yx-wp-fields { grid-template-columns: 1fr; } }
    `;
    document.head.append(style);
}

function createEmptyState() {
    return { version: 1, activeName: "", presets: [] };
}

function ensureState(node) {
    node.properties ||= {};
    let state = node.properties[STATE_KEY];
    if (!state || typeof state !== "object" || Array.isArray(state)) {
        state = createEmptyState();
        node.properties[STATE_KEY] = state;
    }
    state.version = 1;
    if (!Array.isArray(state.presets)) state.presets = [];
    state.presets = state.presets.filter(
        (preset) => preset && typeof preset.name === "string" && Array.isArray(preset.targets),
    );
    if (!state.presets.some((preset) => preset.name === state.activeName)) {
        state.activeName = state.presets[0]?.name || "";
    }
    return state;
}

function activePreset(node) {
    const state = ensureState(node);
    return state.presets.find((preset) => preset.name === state.activeName) || null;
}

function isScalarValue(value) {
    return (
        value === null ||
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value))
    );
}

function isWidgetInput(node, widget) {
    const widgetType = String(widget?.type || "").toLowerCase();
    const converted = widget?.origType !== undefined || widgetType.startsWith("converted-widget");
    if (widgetType === "hidden" && !converted) return false;
    return (node.inputs || []).some((input) => {
        if (!input || input.name !== widget.name) return false;
        return (
            input.link != null ||
            input.link_id != null ||
            converted
        );
    });
}

function isEditableWidget(node, widget) {
    if (!widget || typeof widget.name !== "string" || !widget.name) return false;
    if (CONTROL_WIDGET_NAMES.has(widget.name)) return false;
    if (widget.serialize === false || widget.disabled === true) return false;
    // Danbooru's fuzzy-search text node exposes a normal manual text editor
    // even though its backend definition also advertises a text input slot.
    if (node.type === "DanbooruTextAdvanced" && widget.name === "text") {
        return isScalarValue(widget.value);
    }
    const type = String(widget.type || "").toLowerCase();
    if (
        isWidgetInput(node, widget) ||
        UNSUPPORTED_WIDGET_TYPES.has(type) ||
        type.startsWith("converted-widget") ||
        type.includes("button")
    ) {
        return false;
    }
    return isScalarValue(widget.value);
}

function widgetLabel(widget) {
    return String(widget.label || widget.options?.label || widget.name);
}

function collectEditableWidgets(node) {
    const result = [];
    const seen = new Set();
    for (const widget of node.widgets || []) {
        if (!isEditableWidget(node, widget)) continue;
        const directKey = widget.name;
        if (!seen.has(directKey)) {
            seen.add(directKey);
            result.push({
                key: directKey,
                name: widget.name,
                ownerName: null,
                label: widgetLabel(widget),
                type: String(widget.type || ""),
                propertyValue:
                    node.properties && Object.prototype.hasOwnProperty.call(node.properties, widget.name)
                        ? node.properties[widget.name]
                        : undefined,
                widget,
            });
        }
        for (const linked of widget.linkedWidgets || []) {
            if (!isEditableWidget(node, linked)) continue;
            const linkedKey = `${widget.name}::${linked.name}`;
            if (seen.has(linkedKey)) continue;
            seen.add(linkedKey);
            result.push({
                key: linkedKey,
                name: linked.name,
                ownerName: widget.name,
                label: widgetLabel(linked),
                type: String(linked.type || ""),
                propertyValue:
                    node.properties && Object.prototype.hasOwnProperty.call(node.properties, linked.name)
                        ? node.properties[linked.name]
                        : undefined,
                widget: linked,
            });
        }
    }
    return result;
}

function getNodeById(graph, nodeId) {
    if (!graph?.getNodeById) return null;
    const direct = graph.getNodeById(nodeId);
    if (direct) return direct;
    const numeric = Number(nodeId);
    return Number.isNaN(numeric) ? null : graph.getNodeById(numeric);
}

function canvasSelectedNodes() {
    const canvas = app.canvas;
    const selected = canvas?.selectedItems?.size
        ? [...canvas.selectedItems]
        : Object.values(canvas?.selected_nodes || {});
    return selected.filter(
        (item) =>
            item &&
            item.type !== NODE_TYPE &&
            Array.isArray(item.widgets),
    );
}

function rememberSelectionBeforePointerDown() {
    selectionBeforePointerDown = {
        graph: app.canvas?.graph,
        nodes: canvasSelectedNodes(),
        time: Date.now(),
    };
}

function selectedNodes(controller) {
    const current = canvasSelectedNodes().filter((item) => item.graph === controller.graph);
    if (current.length) return current;
    if (
        selectionBeforePointerDown?.graph === controller.graph &&
        Date.now() - selectionBeforePointerDown.time < 2000
    ) {
        return selectionBeforePointerDown.nodes.filter(
            (item) => item?.graph === controller.graph && item !== controller,
        );
    }
    return [];
}

function nodeTitle(node) {
    return String(node.title || node.type || `Node ${node.id}`);
}

function runGraphChange(controller, action) {
    const graph = controller.graph;
    const canvas = app.canvas;
    canvas?.emitBeforeChange?.();
    graph?.beforeChange?.();
    try {
        return action();
    } finally {
        graph?.change?.();
        graph?.afterChange?.();
        canvas?.emitAfterChange?.();
        graph?.setDirtyCanvas?.(true, true);
        controller.setDirtyCanvas?.(true, true);
    }
}

function syncCustomTextArea(node, value) {
    const isPassthrough = node.type === "DanbooruTextPassthrough";
    const isAdvanced = node.type === "DanbooruTextAdvanced";
    if (!isPassthrough && !isAdvanced || typeof value !== "string") return;
    const roots = [];
    for (const widget of node.widgets || []) {
        if (!widget.element) continue;
        // addDOMWidget stores the visible editor under a named widget. Some
        // ComfyUI versions expose only that widget element, while others also
        // expose the container on the hidden text widget.
        if (
            (isAdvanced && (widget.name === "danbooru_text_advanced_ui" || widget.name === "text")) ||
            (isPassthrough && (widget.name === "db_pt_ui" || widget.name === "prompt_text" || widget.name === "text")) ||
            widget.name === "danbooru_text_advanced_ui"
        ) {
            roots.push(widget.element);
        }
    }
    // Keep compatibility with older/custom DOM widget implementations that do
    // not retain a predictable widget name.
    if (!roots.length) {
        for (const widget of node.widgets || []) {
            if (widget.element) roots.push(widget.element);
        }
    }
    const textareas = roots.flatMap((root) =>
        root.matches?.("textarea") ? [root] : [...(root.querySelectorAll?.("textarea") || [])],
    );
    const target =
        textareas.find((item) => {
            const placeholder = String(item.placeholder || "");
            return isAdvanced
                ? placeholder.includes("在此输入或编辑 tag")
                : placeholder.includes("在此输入或编辑");
        }) ||
        textareas.at(-1);
    if (!target) return;
    if (target.value !== value) {
        target.value = value;
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
    }
}

function readCustomTextArea(node) {
    if (node?.type !== "DanbooruTextAdvanced" && node?.type !== "DanbooruTextPassthrough") return undefined;
    const roots = (node.widgets || [])
        .filter((widget) => widget.element)
        .map((widget) => widget.element);
    const textareas = roots.flatMap((root) =>
        root.matches?.("textarea") ? [root] : [...(root.querySelectorAll?.("textarea") || [])],
    );
    const target = textareas.find((item) => {
        const placeholder = String(item.placeholder || "");
        return placeholder.includes("在此输入或编辑");
    });
    return target ? target.value : undefined;
}

function syncWidgetElement(widget, value) {
    const element = widget?.element;
    if (!element || typeof value !== "string") return;
    const controls = element.matches?.("input, textarea")
        ? [element]
        : [...(element.querySelectorAll?.("input, textarea") || [])];
    for (const control of controls) {
        if (control.value === value) continue;
        control.value = value;
        control.dispatchEvent(new Event("input", { bubbles: true }));
        control.dispatchEvent(new Event("change", { bubbles: true }));
    }
}

function syncPresetWidget(node) {
    const state = ensureState(node);
    const combo = node.widgets?.find((widget) => widget.name === "预设");
    if (!combo) return;
    const names = state.presets.map((preset) => preset.name);
    combo.options ||= {};
    combo.options.values = names.length ? names : [EMPTY_PRESET];
    combo.value = state.activeName || EMPTY_PRESET;
    combo.label = names.length ? `预设（${names.length}）` : "预设";
    node.setDirtyCanvas?.(true, true);
}

function setActivePreset(node, name) {
    const state = ensureState(node);
    if (!state.presets.some((preset) => preset.name === name)) return;
    runGraphChange(node, () => {
        state.activeName = name;
        syncPresetWidget(node);
    });
}

function makeStoredWidget(descriptor, node) {
    const visibleValue =
        descriptor.name === "text" && node
            ? readCustomTextArea(node)
            : undefined;
    return {
        key: descriptor.key,
        name: descriptor.name,
        ownerName: descriptor.ownerName,
        label: descriptor.label,
        type: descriptor.type,
        value:
            descriptor.propertyValue !== undefined
                ? descriptor.propertyValue
                : visibleValue !== undefined
                    ? visibleValue
                    : descriptor.widget.value,
    };
}

function makeTarget(node, descriptors) {
    return {
        nodeId: String(node.id),
        nodeType: String(node.type || ""),
        nodeTitle: nodeTitle(node),
        widgets: descriptors.map((descriptor) => makeStoredWidget(descriptor, node)),
    };
}

function describeErrorList(title, errors) {
    const visible = errors.slice(0, 8);
    const suffix = errors.length > visible.length ? `\n另有 ${errors.length - visible.length} 项。` : "";
    return `${title}\n\n${visible.map((item) => `• ${item}`).join("\n")}${suffix}`;
}

async function comboAcceptsValue(widget, value) {
    if (String(widget.type || "").toLowerCase() !== "combo") return true;
    let values = widget.options?.values;
    if (typeof values === "function") values = await values.call(widget);
    if (!Array.isArray(values) || !values.length) return true;
    return values.some((entry) => {
        if (entry === value) return true;
        if (entry && typeof entry === "object") {
            return entry.value === value || entry.content === value;
        }
        return false;
    });
}

async function preflightPreset(controller, preset) {
    const changes = [];
    const errors = [];
    for (const target of preset.targets) {
        const node = getNodeById(controller.graph, target.nodeId);
        if (!node) {
            errors.push(`${target.nodeTitle || target.nodeType}：目标节点不存在`);
            continue;
        }
        if (String(node.type || "") !== String(target.nodeType || "")) {
            errors.push(`${target.nodeTitle || target.nodeId}：节点类型已经改变`);
            continue;
        }
        const available = new Map(collectEditableWidgets(node).map((item) => [item.key, item]));
        for (const stored of target.widgets || []) {
            const descriptor = available.get(stored.key || stored.name);
            if (!descriptor) {
                errors.push(`${nodeTitle(node)} / ${stored.label || stored.name}：控件不存在或已不可手动调节`);
                continue;
            }
            if (!isScalarValue(stored.value)) {
                errors.push(`${nodeTitle(node)} / ${descriptor.label}：预设值不受支持`);
                continue;
            }
            try {
                if (!(await comboAcceptsValue(descriptor.widget, stored.value))) {
                    errors.push(`${nodeTitle(node)} / ${descriptor.label}：选项当前不可用`);
                    continue;
                }
            } catch (error) {
                errors.push(`${nodeTitle(node)} / ${descriptor.label}：无法读取可用选项`);
                continue;
            }
            changes.push({ node, descriptor, value: stored.value });
        }
    }
    return { changes, errors };
}

async function applyPreset(controller) {
    const preset = activePreset(controller);
    if (!preset) throw new Error("请先创建或选择一个预设。");
    const { changes, errors } = await preflightPreset(controller, preset);
    if (errors.length) throw new Error(describeErrorList("预设未应用，请先处理以下问题：", errors));
    if (!changes.length) throw new Error("当前预设没有可应用的参数。");

    runGraphChange(controller, () => {
        for (const { node, descriptor, value } of changes) {
            const widget = descriptor.widget;
            const propertyMatches =
                !node.properties ||
                !Object.prototype.hasOwnProperty.call(node.properties, descriptor.name) ||
                Object.is(node.properties[descriptor.name], value);
            if (Object.is(widget.value, value) && propertyMatches) continue;
            widget.value = value;
            // Some custom nodes render a manual control from node.properties
            // and only keep a hidden widget for prompt serialization.
            if (node.properties && Object.prototype.hasOwnProperty.call(node.properties, descriptor.name)) {
                node.properties[descriptor.name] = value;
            }
            widget.callback?.(
                value,
                app.canvas,
                node,
                app.canvas?.graph_mouse || [0, 0],
                {},
            );
            // A legacy callback may normalize an INT/FLOAT by its own step.
            // The preset represents the explicit value the user saved, so keep
            // that exact value as the final widget state.
            widget.value = value;
            syncCustomTextArea(node, value);
            syncWidgetElement(widget, value);
            node.setDirtyCanvas?.(true, true);
        }
    });
}

function updatePresetValues(controller) {
    const preset = activePreset(controller);
    if (!preset) throw new Error("请先创建或选择一个预设。");
    const errors = [];
    const captures = [];
    for (const target of preset.targets) {
        const node = getNodeById(controller.graph, target.nodeId);
        if (!node || String(node.type || "") !== String(target.nodeType || "")) {
            errors.push(`${target.nodeTitle || target.nodeId}：目标节点不存在或类型已经改变`);
            continue;
        }
        const available = new Map(collectEditableWidgets(node).map((item) => [item.key, item]));
        for (const stored of target.widgets || []) {
            const descriptor = available.get(stored.key || stored.name);
            if (!descriptor) {
                errors.push(`${nodeTitle(node)} / ${stored.label || stored.name}：控件不存在或已不可手动调节`);
                continue;
            }
            captures.push({ stored, descriptor, node });
        }
    }
    if (errors.length) throw new Error(describeErrorList("预设未更新，请先处理以下问题：", errors));
    if (!captures.length) throw new Error("当前预设没有可更新的参数。");
    runGraphChange(controller, () => {
        for (const { stored, descriptor, node } of captures) {
            const visibleValue =
                descriptor.name === "text" ? readCustomTextArea(node) : undefined;
            stored.value = visibleValue !== undefined ? visibleValue : descriptor.widget.value;
        }
    });
}

function removePreset(controller) {
    const preset = activePreset(controller);
    if (!preset) throw new Error("当前没有可删除的预设。");
    if (!window.confirm(`删除预设“${preset.name}”？`)) return;
    runGraphChange(controller, () => {
        const state = ensureState(controller);
        state.presets = state.presets.filter((item) => item !== preset);
        state.activeName = state.presets[0]?.name || "";
        syncPresetWidget(controller);
    });
}

function hostForOverlay() {
    const canvasElement = app.canvas?.canvas;
    return canvasElement?.closest(".graph-canvas-container") || canvasElement?.parentElement || document.body;
}

function openPresetEditor(controller, preset = null) {
    installStyles();
    const selected = selectedNodes(controller);
    if (!preset && !selected.length) {
        throw new Error("请先在画布上选择至少一个包含可调参数的目标节点。");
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

    const overlay = element("div", "yx-wp-overlay");
    const dialog = element("section", "yx-wp-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const header = element("header", "yx-wp-header");
    header.append(element("h2", "", preset ? "配置工作流预设" : "新建工作流预设"));
    const close = element("button", "yx-wp-close", "×");
    close.type = "button";
    close.title = "关闭";
    close.setAttribute("aria-label", "关闭");
    header.append(close);
    const body = element("div", "yx-wp-body");
    const nameField = element("div", "yx-wp-name");
    const nameLabel = element("label", "", "预设名称");
    const nameInput = element("input");
    nameInput.type = "text";
    nameInput.maxLength = 80;
    nameInput.value = preset?.name || "";
    nameLabel.htmlFor = `yx-wp-name-${controller.id}`;
    nameInput.id = nameLabel.htmlFor;
    nameField.append(nameLabel, nameInput);
    body.append(nameField);

    if (missingTargets.length) {
        body.append(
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
            new Set((target.widgets || []).map((widget) => widget.key || widget.name)),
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
        body.append(section);
    }
    if (!rows.length) {
        body.append(element("div", "yx-wp-empty", "所选节点没有可直接手动调节的参数。"));
    }

    const footer = element("footer", "yx-wp-footer");
    const cancel = element("button", "yx-wp-button", "取消");
    cancel.type = "button";
    const save = element("button", "yx-wp-button primary", "保存");
    save.type = "button";
    footer.append(cancel, save);
    dialog.append(header, body, footer);
    overlay.append(dialog);

    const host = hostForOverlay();
    let changedPosition = false;
    const oldPosition = host.style?.position || "";
    if (host !== document.body && getComputedStyle(host).position === "static") {
        host.style.position = "relative";
        changedPosition = true;
    }
    const keyHandler = (event) => {
        if (event.key === "Escape") closeDialog();
    };
    const closeDialog = () => {
        overlay.remove();
        document.removeEventListener("keydown", keyHandler);
        if (changedPosition && host.isConnected) host.style.position = oldPosition;
    };
    close.addEventListener("click", closeDialog);
    cancel.addEventListener("click", closeDialog);
    overlay.addEventListener("mousedown", (event) => {
        if (event.target === overlay) closeDialog();
    });
    overlay.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });
    save.addEventListener("click", () => {
        try {
            const name = nameInput.value.trim();
            if (!name) throw new Error("预设名称不能为空。");
            const state = ensureState(controller);
            const collision = state.presets.find((item) => item.name === name && item !== preset);
            if (collision) throw new Error("已经存在同名预设。");
            const chosen = rows.filter((row) => row.checkbox.checked);
            if (!chosen.length) throw new Error("请至少选择一个参数。");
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
                syncPresetWidget(controller);
            });
            closeDialog();
        } catch (error) {
            window.alert(error.message);
        }
    });
    host.append(overlay);
    document.addEventListener("keydown", keyHandler);
    setTimeout(() => nameInput.focus(), 0);
}

function addControlWidget(node, type, name, value, callback, options = {}) {
    const widget = node.addWidget(type, name, value, callback, options);
    widget.serialize = false;
    widget.options = { ...(widget.options || {}), serialize: false };
    return widget;
}

function showError(action) {
    Promise.resolve()
        .then(action)
        .catch((error) => window.alert(error.message));
}

app.registerExtension({
    name: "YXNode.WorkflowPresets",
    setup() {
        document.addEventListener("pointerdown", rememberSelectionBeforePointerDown, true);
    },
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_TYPE) return;
        const originalOnNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            originalOnNodeCreated?.apply(this, arguments);
            ensureState(this);
            addControlWidget(this, "combo", "预设", EMPTY_PRESET, (name) => {
                if (name !== EMPTY_PRESET) setActivePreset(this, name);
            }, { values: [EMPTY_PRESET] });
            addControlWidget(this, "button", "新建预设", null, () =>
                showError(() => openPresetEditor(this)),
            );
            addControlWidget(this, "button", "配置预设", null, () =>
                showError(() => {
                    const preset = activePreset(this);
                    if (!preset) throw new Error("请先创建或选择一个预设。");
                    openPresetEditor(this, preset);
                }),
            );
            addControlWidget(this, "button", "更新当前值", null, () =>
                showError(() => updatePresetValues(this)),
            );
            addControlWidget(this, "button", "应用预设", null, () =>
                showError(() => applyPreset(this)),
            );
            addControlWidget(this, "button", "删除预设", null, () =>
                showError(() => removePreset(this)),
            );
            this.serialize_widgets = false;
            this.setSize?.([
                Math.max(this.size[0], 310),
                Math.max(this.computeSize?.()[1] || this.size[1], 190),
            ]);
            setTimeout(() => syncPresetWidget(this), 0);
        };

        const originalOnConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            originalOnConfigure?.apply(this, arguments);
            setTimeout(() => syncPresetWidget(this), 0);
        };
    },
});

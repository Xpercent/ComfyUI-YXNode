const { app } = window.comfyAPI.app;
import { yxNodeConsole } from "./yxnode_console.js";

export const LEGACY_NODE_TYPE = "WorkflowPresets";
export const STATE_KEY = "yxWorkflowPresets";
export const UNSUPPORTED_WIDGET_TYPES = new Set([
    "button",
    "converted-widget",
    "image",
    "audio",
    "video",
    "preview",
]);

let selectionBeforePointerDown = null;

export function createEmptyState() {
    return { version: 1, activeName: "", presets: [] };
}

export function normalizeState(state) {
    if (!state || typeof state !== "object" || Array.isArray(state)) {
        state = createEmptyState();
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

export function ensureState(graph = app.canvas?.graph || app.graph) {
    if (!graph) throw new Error("当前没有可用的工作流。");
    graph.extra ||= {};
    const state = normalizeState(graph.extra[STATE_KEY]);
    graph.extra[STATE_KEY] = state;
    return state;
}

export function activePreset(graph) {
    const state = ensureState(graph);
    return state.presets.find((preset) => preset.name === state.activeName) || null;
}

export function isScalarValue(value) {
    return (
        value === null ||
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value))
    );
}

export function isWidgetInput(node, widget) {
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

export function isEditableWidget(node, widget) {
    if (!widget || typeof widget.name !== "string" || !widget.name) return false;
    if (widget.serialize === false || widget.disabled === true) return false;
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

export function widgetLabel(widget) {
    return String(widget.label || widget.options?.label || widget.name);
}

export function collectEditableWidgets(node) {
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

export function getNodeById(graph, nodeId) {
    if (!graph?.getNodeById) return null;
    const direct = graph.getNodeById(nodeId);
    if (direct) return direct;
    const numeric = Number(nodeId);
    return Number.isNaN(numeric) ? null : graph.getNodeById(numeric);
}

export function canvasSelectedNodes() {
    const canvas = app.canvas;
    const selected = canvas?.selectedItems?.size
        ? [...canvas.selectedItems]
        : Object.values(canvas?.selected_nodes || {});
    return selected.filter(
        (item) =>
            item &&
            item.type !== LEGACY_NODE_TYPE &&
            Array.isArray(item.widgets),
    );
}

export function rememberSelectionBeforePointerDown() {
    selectionBeforePointerDown = {
        graph: app.canvas?.graph,
        nodes: canvasSelectedNodes(),
        time: Date.now(),
    };
}

export function selectedNodes(graph) {
    const current = canvasSelectedNodes().filter((item) => item.graph === graph);
    if (current.length) return current;
    if (
        selectionBeforePointerDown?.graph === graph &&
        Date.now() - selectionBeforePointerDown.time < 2000
    ) {
        return selectionBeforePointerDown.nodes.filter(
            (item) => item?.graph === graph,
        );
    }
    return [];
}

export function nodeTitle(node) {
    return String(node.title || node.type || `Node ${node.id}`);
}

export function runGraphChange(graph, action) {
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
    }
}

export function syncCustomTextArea(node, value) {
    if (typeof value !== "string") return;
    const target = customTextareas(node).find((item) =>
        String(item.placeholder || "").includes("在此输入或编辑"),
    );
    setElementValue(target, value);
}

export function readCustomTextArea(node) {
    return customTextareas(node).find((item) =>
        String(item.placeholder || "").includes("在此输入或编辑"),
    )?.value;
}

export function customTextareas(node) {
    if (node?.type !== "DanbooruTextAdvanced" && node?.type !== "DanbooruTextPassthrough") return [];
    const preferred = node.type === "DanbooruTextAdvanced"
        ? new Set(["danbooru_text_advanced_ui", "text"])
        : new Set(["db_pt_ui", "prompt_text", "text"]);
    let roots = (node.widgets || [])
        .filter((widget) => widget.element && preferred.has(widget.name))
        .map((widget) => widget.element);
    if (!roots.length) roots = (node.widgets || []).filter((widget) => widget.element).map((widget) => widget.element);
    return roots.flatMap((root) =>
        root.matches?.("textarea") ? [root] : [...(root.querySelectorAll?.("textarea") || [])],
    );
}

export function setElementValue(element, value) {
    if (!element || element.value === value) return;
    element.value = value;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
}

export function syncWidgetElement(widget, value) {
    if (typeof value !== "string" || !widget?.element) return;
    const element = widget.element;
    const controls = element.matches?.("input, textarea")
        ? [element]
        : [...(element.querySelectorAll?.("input, textarea") || [])];
    controls.forEach((control) => setElementValue(control, value));
}

export function makeStoredWidget(descriptor, node) {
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

export function makeTarget(node, descriptors) {
    return {
        nodeId: String(node.id),
        nodeType: String(node.type || ""),
        nodeTitle: nodeTitle(node),
        widgets: descriptors.map((descriptor) => makeStoredWidget(descriptor, node)),
    };
}

export function describeErrorList(title, errors) {
    const visible = errors.slice(0, 8);
    const suffix = errors.length > visible.length ? `\n另有 ${errors.length - visible.length} 项。` : "";
    return `${title}\n\n${visible.map((item) => `• ${item}`).join("\n")}${suffix}`;
}

export async function comboAcceptsValue(widget, value) {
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

export async function preflightPreset(graph, preset) {
    const changes = [];
    const errors = [];
    for (const target of preset.targets) {
        const node = getNodeById(graph, target.nodeId);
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

export async function applyPreset(graph, preset = activePreset(graph)) {
    if (!preset) throw new Error("请先创建或选择一个预设。");
    const { changes, errors } = await preflightPreset(graph, preset);
    if (errors.length) throw new Error(describeErrorList("预设未应用，请先处理以下问题：", errors));
    if (!changes.length) throw new Error("当前预设没有可应用的参数。");

    runGraphChange(graph, () => {
        ensureState(graph).activeName = preset.name;
        for (const { node, descriptor, value } of changes) {
            const widget = descriptor.widget;
            const propertyMatches =
                !node.properties ||
                !Object.prototype.hasOwnProperty.call(node.properties, descriptor.name) ||
                Object.is(node.properties[descriptor.name], value);
            if (Object.is(widget.value, value) && propertyMatches) continue;
            widget.value = value;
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
            widget.value = value;
            syncCustomTextArea(node, value);
            syncWidgetElement(widget, value);
            node.setDirtyCanvas?.(true, true);
        }
    });
}

export function updatePresetValues(graph, preset = activePreset(graph)) {
    if (!preset) throw new Error("请先创建或选择一个预设。");
    const errors = [];
    const captures = [];
    for (const target of preset.targets) {
        const node = getNodeById(graph, target.nodeId);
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
    runGraphChange(graph, () => {
        ensureState(graph).activeName = preset.name;
        for (const { stored, descriptor, node } of captures) {
            const visibleValue =
                descriptor.name === "text" ? readCustomTextArea(node) : undefined;
            stored.value = visibleValue !== undefined ? visibleValue : descriptor.widget.value;
        }
    });
}

export function removePreset(graph, preset = activePreset(graph)) {
    if (!preset) throw new Error("当前没有可删除的预设。");
    if (!window.confirm(`删除预设“${preset.name}”？`)) return;
    runGraphChange(graph, () => {
        const state = ensureState(graph);
        state.presets = state.presets.filter((item) => item !== preset);
        state.activeName = state.presets[0]?.name || "";
    });
}

function showError(action) {
    Promise.resolve()
        .then(action)
        .catch((error) => window.alert(error.message));
}

function mergeLegacyState(target, source) {
    source = normalizeState(source);
    const names = new Set(target.presets.map((preset) => preset.name));
    for (const preset of source.presets) {
        if (!names.has(preset.name)) {
            target.presets.push(preset);
            names.add(preset.name);
        }
    }
    if (!target.activeName && names.has(source.activeName)) target.activeName = source.activeName;
    normalizeState(target);
}

export function migrateLegacyWorkflow(graphData, missingNodeTypes) {
    if (!Array.isArray(graphData?.nodes)) return;
    const legacyNodes = graphData.nodes.filter((node) => node?.type === LEGACY_NODE_TYPE);
    if (!legacyNodes.length) return;

    graphData.extra ||= {};
    const state = normalizeState(graphData.extra[STATE_KEY]);
    for (const node of legacyNodes) mergeLegacyState(state, node.properties?.[STATE_KEY]);
    graphData.extra[STATE_KEY] = state;

    const removedIds = new Set(legacyNodes.map((node) => String(node.id)));
    graphData.nodes = graphData.nodes.filter((node) => !removedIds.has(String(node?.id)));
    if (Array.isArray(graphData.links)) {
        graphData.links = graphData.links.filter((link) => {
            const originId = Array.isArray(link) ? link[1] : link?.origin_id;
            const targetId = Array.isArray(link) ? link[3] : link?.target_id;
            return !removedIds.has(String(originId)) && !removedIds.has(String(targetId));
        });
    }

    if (missingNodeTypes instanceof Set) missingNodeTypes.delete(LEGACY_NODE_TYPE);
    if (Array.isArray(missingNodeTypes)) {
        const index = missingNodeTypes.indexOf(LEGACY_NODE_TYPE);
        if (index >= 0) missingNodeTypes.splice(index, 1);
    }
}

app.registerExtension({
    name: "YXNode.WorkflowPresets",
    setup() {
        document.addEventListener("pointerdown", rememberSelectionBeforePointerDown, true);
    },
    beforeConfigureGraph(graphData, missingNodeTypes) {
        migrateLegacyWorkflow(graphData, missingNodeTypes);
    },
    actionBarButtons: [
        {
            icon: "icon-[mdi--bookmark-multiple-outline] size-4",
            tooltip: "工作流预设",
            onClick: () => showError(() => yxNodeConsole.open()),
        },
    ],
});

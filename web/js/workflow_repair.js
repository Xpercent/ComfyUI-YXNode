import { app } from "../../../scripts/app.js";

const TITLE = "YXNode 工作流修复";
const RESOURCE_ID = /^(?:[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$|(?:resource|asset|file|media):)/i;

let card;
let notice;
let candidateMode = "name";

function graphScopes(root) {
    return [root, ...root.subgraphs.values()];
}

function workflowScopes(workflow) {
    return [workflow, ...(workflow.definitions?.subgraphs ?? [])];
}

function orphanedSlots(node, hasLink, clear = false) {
    let count = 0;
    for (const input of node.inputs ?? []) {
        if (input.link == null || hasLink(input.link)) continue;
        count++;
        if (clear) input.link = null;
    }
    for (const output of node.outputs ?? []) {
        const links = output.links;
        if (!links) continue;
        const missing = links.reduce((total, id) => total + Number(!hasLink(id)), 0);
        count += missing;
        if (clear && missing) output.links = links.filter(hasLink);
    }
    return count;
}

function comboValues(widget) {
    const options = widget.options;
    const values = options?.values;
    if (Array.isArray(values)) return values;
    return typeof values === "function" ? values.call(options, widget) ?? [] : [];
}


function scan(root) {
    const registry = LiteGraph.registered_node_types;
    const issues = [];
    let orphans = 0;
    for (const graph of graphScopes(root)) {
        const linkIds = new Set();
        for (const id of graph.links.keys()) linkIds.add(String(id));
        const hasLink = (id) => linkIds.has(String(id));
        for (const node of graph.nodes) {
            orphans += orphanedSlots(node.last_serialization ?? node, hasLink);
            const type = node.last_serialization?.type ?? node.type;
            if (graph.subgraphs.has(type) || RESOURCE_ID.test(type)) continue;
            if (!Object.hasOwn(registry, type)) issues.push({ graph, node, kind: "节点", type });
        }
    }
    return { issues, orphans };
}



function words(value) {
    return value.normalize("NFKC").replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function pairs(text) {
    const result = new Set();
    for (let i = 1; i < text.length; i++) result.add(text.slice(i - 1, i + 1));
    return result;
}

function nameMatcher(name) {
    const compact = words(name).join("");
    const source = pairs(compact);
    return (candidate) => {
        const target = words(candidate).join("");
        if (compact && compact === target) return 2;
        const other = pairs(target);
        if (!source.size || !other.size) return 0;
        let common = 0;
        for (const pair of other) if (source.has(pair)) common++;
        return (2 * common) / (source.size + other.size);
    };
}


function rank(items, score) {
    return items.map((item) => ({ item, score: score(item) })).sort((a, b) => b.score - a.score);
}

function nodeNameMatcher(name) {
    const normalize = (value) => words(value).map((word) => /^(literal|primitive)$/.test(word) ? "constant" : word);
    const source = new Set(normalize(name));
    const fuzzy = nameMatcher(name);
    return (value) => {
        const target = new Set(normalize(value));
        let shared = 0;
        for (const word of target) if (source.has(word)) shared++;
        return Math.max(shared / (source.size + target.size - shared || 1), fuzzy(value) * 0.5);
    };
}

function incidentLinks(id, links, floatingLinks) {
    const result = [];
    for (const [items, floating] of [[links, false], [floatingLinks, true]]) {
        for (const link of items ?? []) {
            const tuple = Array.isArray(link);
            const origin = String(tuple ? link[1] : link.origin_id) === String(id) ? Number(tuple ? link[2] : link.origin_slot) : null;
            const target = String(tuple ? link[3] : link.target_id) === String(id) ? Number(tuple ? link[4] : link.target_slot) : null;
            if (origin !== null || target !== null) {
                result.push({ id: tuple ? link[0] : link.id, origin, target, type: tuple ? link[5] : link.type, floating });
            }
        }
    }
    return result;
}

function slotMap(previous = [], next = [], links, endpoint) {
    const linked = new Map();
    for (const link of links) {
        const index = link[endpoint];
        if (index === null || !previous[index]) continue;
        if (!linked.has(index)) linked.set(index, []);
        linked.get(index).push(link.type);
    }
    const name = (slot) => words(slot.widget?.name ?? slot.name ?? "").join("");
    const wildcard = (type) => !type || type === "*" || type === "0";
    const compatible = (from, to, types) => from.type === to.type || (
        LiteGraph.isValidConnection(from.type, to.type) && types.every((type) =>
            LiteGraph.isValidConnection(type, to.type) && (!wildcard(from.type) || !wildcard(type) || wildcard(to.type)))
    );
    const result = new Map();
    const used = new Set();
    for (const [index, types] of linked) {
        const sourceName = name(previous[index]);
        if (!sourceName) continue;
        const slot = next.findIndex((to, i) => !used.has(i) && sourceName === name(to) && compatible(previous[index], to, types));
        if (slot < 0) continue;
        result.set(index, slot);
        used.add(slot);
    }
    const remaining = [...linked].filter(([index]) => !result.has(index));
    for (const [index, types] of remaining) {
        const matches = next.flatMap((to, i) => !used.has(i) && compatible(previous[index], to, types) ? [i] : []);
        if (matches.length !== 1) continue;
        const [slot] = matches;
        if (remaining.some(([other, otherTypes]) => other !== index && compatible(previous[other], next[slot], otherTypes))) continue;
        result.set(index, slot);
        used.add(slot);
    }
    return result;
}
function interfaceScore(previous, shape) {
    let matched = 0;
    let total = 0;
    for (const [oldSlots, nextSlots] of [
        [previous.inputs ?? [], shape.inputs ?? []],
        [previous.outputs ?? [], shape.outputs ?? []],
    ]) {
        if (!oldSlots.length) continue;
        const names = (slot) => words(slot.widget?.name ?? slot.name ?? "").join("");
        const compatible = (from, to) => from.type === to.type || LiteGraph.isValidConnection(from.type, to.type);
        const edges = oldSlots.map((from) => nextSlots.map((to, index) => ({ index,
            score: (names(from) && names(from) === names(to) ? 2 : 0) + (from.type === to.type ? 1 : 0),
        })).filter(({ index }) => compatible(from, nextSlots[index])).sort((a, b) => b.score - a.score));
        const assigned = new Array(nextSlots.length).fill(-1);
        const assign = (source, seen) => {
            for (const { index } of edges[source]) {
                if (seen.has(index)) continue;
                seen.add(index);
                if (assigned[index] < 0 || assign(assigned[index], seen)) {
                    assigned[index] = source;
                    return true;
                }
            }
            return false;
        };
        for (let source = 0; source < oldSlots.length; source++) {
            if (assign(source, new Set())) matched++;
        }
        total += Math.max(oldSlots.length, nextSlots.length);
    }
    return total ? matched / total : 1;
}

function nodeDataShape(ctor) {
    const data = ctor.nodeData ?? ctor.prototype?.nodeData;
    if (!data) return;
    const slotType = (spec) => {
        const type = typeof spec === "string" ? spec : Array.isArray(spec) ? spec[0] : spec?.type ?? spec?.inputType ?? spec?.name;
        return Array.isArray(type) ? type.join(",") : typeof type === "string" ? type : "";
    };
    const inputs = [];
    for (const group of [data.input?.required, data.input?.optional]) {
        if (!group || typeof group !== "object") continue;
        for (const [name, spec] of Object.entries(group)) inputs.push({ name, type: slotType(spec) });
    }
    const outputs = (Array.isArray(data.output) ? data.output : []).map((type, index) => ({
        name: data.output_name?.[index] ?? data.output_names?.[index] ?? "",
        type: slotType(type),
    }));
    return inputs.length || outputs.length ? { inputs, outputs } : undefined;
}

function nodeChoices(node, missingType, graph, candidates, mode = candidateMode) {
    const registry = Object.entries(LiteGraph.registered_node_types);
    const match = nodeNameMatcher(missingType);
    const previous = node.serialize();
    const oldSlots = (previous.inputs?.length ?? 0) + (previous.outputs?.length ?? 0);
    if (mode === "interface" && !oldSlots) return [];
    const links = incidentLinks(node.id, graph.links.values(), graph.floatingLinks?.values());
    const nearby = mode === "interface"
        ? rank(registry, ([, ctor]) => {
            const shape = nodeDataShape(ctor);
            return shape ? interfaceScore(previous, shape) : 0;
        }).filter(({ score }) => score > 0).slice(0, 32)
        : rank(registry, ([type, ctor]) => Math.max(match(type), match(ctor.title ?? type)))
            .filter(({ score }) => score >= 0.18).slice(0, 24);
    const choices = [];
    for (const { item: [type, ctor] } of nearby) {
        try {
            if (!candidates.has(type)) candidates.set(type, LiteGraph.createNode(type));
            const candidate = candidates.get(type);
            if (!candidate) continue;
            const { dropped, resetsWidgets } = replacement(previous, type, links, candidate);
            const interfaces = interfaceScore(previous, candidate.serialize());
            if (mode === "interface" && interfaces <= 0) continue;
            const score = Math.max(match(type), match(ctor.title ?? type));
            const details = [dropped.size ? `应用后会断开 ${dropped.size} 条无法匹配的连线，请在副本中检查。` : "",
                `接口匹配 ${Math.round(interfaces * 100)}%`].filter(Boolean).join(" · ");
            const title = ctor.title && ctor.title !== type ? `${ctor.title} (${type})` : type;
            choices.push({ value: type, label: title, details, dropped, resetsWidgets, score, interfaces });
        } catch (error) {
            console.warn(`[${TITLE}] 无法检查候选节点 ${type}`, error);
        }
    }
    const compareMode = mode === "interface"
        ? (a, b) => b.interfaces - a.interfaces || b.score - a.score
        : (a, b) => b.score - a.score || b.interfaces - a.interfaces;
    return choices.sort((a, b) => a.dropped.size - b.dropped.size || compareMode(a, b)).slice(0, 6);
}

function acceptsWidgetValue(widget, value) {
    switch (widget.type) {
        case "combo": return comboValues(widget).includes(value);
        case "text":
        case "customtext": return typeof value === "string";
        case "number":
        case "slider": return typeof value === "number";
        case "toggle": return typeof value === "boolean";
        default:
            if (value === null) return widget.value === null;
            return value !== undefined && widget.value != null && typeof value === typeof widget.value &&
                Array.isArray(value) === Array.isArray(widget.value);
    }
}

function migrateWidgets(previous, candidate, data) {
    const widgets = (candidate.widgets ?? []).filter((widget) => widget.serialize !== false);
    const named = Object.entries(previous.widgets_values_named ?? {});
    const oldValues = named.length ? named.map(([, value]) => value) : previous.widgets_values ?? [];
    const oldByName = new Map(named.map(([name], index) => [name, index]));
    const used = new Set();
    const matched = new Map();
    const match = (target, source) => {
        matched.set(target, source);
        used.add(source);
    };
    for (const [target, widget] of widgets.entries()) {
        // Legacy workflows have no saved widget names; their order is the mapping.
        const source = named.length ? oldByName.get(widget.name) : target;
        if (source === undefined || used.has(source)) continue;
        if (acceptsWidgetValue(widget, oldValues[source])) match(target, source);
    }
    if (named.length && used.size < oldValues.length) {
        // A renamed widget can still be restored if the value has exactly one compatible destination.
        const unmatched = widgets.flatMap((widget, index) => matched.has(index) || oldByName.has(widget.name) ? [] : [index]);
        const proposals = new Map();
        for (const [source, [name, value]] of named.entries()) {
            if (used.has(source) || widgets.some((widget) => widget.name === name)) continue;
            const targets = unmatched.filter((target) => acceptsWidgetValue(widgets[target], value));
            if (targets.length !== 1) continue;
            const [target] = targets;
            proposals.set(target, proposals.has(target) ? null : source);
        }
        for (const [target, source] of proposals) if (source !== null) match(target, source);
    }
    if (used.size) {
        const values = widgets.map((widget, index) => {
            if (!matched.has(index)) return widget.value ?? null;
            const value = oldValues[matched.get(index)];
            return value !== null && typeof value === "object" ? structuredClone(value) : value;
        });
        data.widgets_values = values;
        data.widgets_values_named = Object.fromEntries(widgets.map((widget, i) => [widget.name, values[i]]));
    }
    return used.size < oldValues.length;
}

function replacement(previous, type, links, candidate) {
    const shape = candidate.serialize();
    const inputs = slotMap(previous.inputs, shape.inputs, links, "target");
    const outputs = slotMap(previous.outputs, shape.outputs, links, "origin");
    const data = {
        id: previous.id, type, pos: previous.pos, size: previous.size, mode: previous.mode, flags: previous.flags,
        ...(previous.title && previous.title !== previous.type && { title: previous.title }),
        properties: { ...shape.properties, "Node name for S&R": type },
        inputs: shape.inputs?.map((slot) => ({ ...slot, link: null })),
        outputs: shape.outputs?.map((slot) => ({ ...slot, links: [] })),
    };
    const resetsWidgets = migrateWidgets(previous, candidate, data);
    const kept = new Map();
    const dropped = new Set();
    for (const link of links) {
        const origin = link.origin === null ? null : outputs.get(link.origin);
        const target = link.target === null ? null : inputs.get(link.target);
        if (origin === undefined || target === undefined) {
            dropped.add(String(link.id));
            continue;
        }
        kept.set(String(link.id), { origin, target });
        if (link.floating) continue;
        if (origin !== null) data.outputs[origin].links.push(link.id);
        if (target !== null) data.inputs[target].link = link.id;
    }
    return { data, kept, dropped, resetsWidgets };
}


function element(tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
}

function button(text, action) {
    const el = element("button", text);
    el.type = "button";
    el.addEventListener("click", action);
    return el;
}

function hideCard() {
    if (card) card.panel.style.display = "none";
}

function placeCard(panel, x, y) {
    const { width, height } = panel.getBoundingClientRect();
    const clamp = (position, available) => Math.max(0, Math.min(position, available));
    Object.assign(panel.style, {
        left: `${clamp(x, window.innerWidth - width)}px`,
        top: `${clamp(y, window.innerHeight - height)}px`,
        right: "auto",
        bottom: "auto",
    });
}

function keepCardOnScreen(panel) {
    if (panel.style.display === "none" || !panel.style.left) return;
    const { left, top } = panel.getBoundingClientRect();
    placeCard(panel, left, top);
}

function createCard() {
    const panel = element("section");
    panel.setAttribute("aria-label", TITLE);
    Object.assign(panel.style, {
        position: "fixed", right: "12px", bottom: "12px", zIndex: "1000",
        display: "none", flexDirection: "column", boxSizing: "border-box",
        width: "min(380px, calc(100vw - 24px))", maxHeight: "min(720px, 96dvh, calc(100dvh - 24px))",
        background: "var(--comfy-menu-bg, Canvas)", color: "var(--input-text, CanvasText)",
        border: "1px solid var(--border-color, GrayText)", borderRadius: "8px", overflow: "hidden",
        fontSize: "13px",
    });
    panel.addEventListener("pointerdown", (event) => event.stopPropagation());
    panel.addEventListener("wheel", (event) => event.stopPropagation());

    const header = element("header");
    Object.assign(header.style, {
        display: "flex", alignItems: "center", gap: "8px", padding: "6px 10px",
        borderBottom: "1px solid var(--border-color, GrayText)",
    });
    const handle = element("h2", TITLE);
    Object.assign(handle.style, { flex: "1", fontWeight: "bold", cursor: "grab", userSelect: "none", touchAction: "none" });
    handle.title = "拖动以移动修复卡片";
    let offsetX, offsetY;
    handle.addEventListener("pointerdown", (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        const { left, top } = panel.getBoundingClientRect();
        offsetX = event.clientX - left;
        offsetY = event.clientY - top;
        handle.setPointerCapture(event.pointerId);
        handle.style.cursor = "grabbing";
    });
    handle.addEventListener("pointermove", (event) => {
        if (!handle.hasPointerCapture(event.pointerId)) return;
        placeCard(panel, event.clientX - offsetX, event.clientY - offsetY);
    });
    handle.addEventListener("lostpointercapture", () => { handle.style.cursor = "grab"; });
    const close = button("×", hideCard);
    close.setAttribute("aria-label", "关闭修复卡片");
    header.append(handle, button("复查", () => render()), close);

    const body = element("div");
    Object.assign(body.style, { overflowY: "auto", minHeight: "0", overscrollBehavior: "contain", padding: "6px 10px" });
    const footer = element("footer");
    Object.assign(footer.style, { flexShrink: "0", padding: "6px 10px", borderTop: "1px solid var(--border-color, GrayText)" });
    panel.append(header, body, footer);
    document.body.append(panel);
    window.addEventListener("resize", () => keepCardOnScreen(panel));
    return { panel, body, footer };
}

function updateLinks(scope, { kept, dropped }) {
    const keep = (id) => !dropped.has(String(id));
    const update = (links) => links.flatMap((link) => {
        const tuple = Array.isArray(link);
        const id = tuple ? link[0] : link.id;
        if (!keep(id)) return [];
        const endpoints = kept.get(String(id));
        if (!endpoints) return [link];
        const { origin, target } = endpoints;
        if (tuple) {
            const next = link.slice();
            if (origin !== null) next[2] = origin;
            if (target !== null) next[4] = target;
            return [next];
        }
        return [{ ...link, origin_slot: origin ?? link.origin_slot, target_slot: target ?? link.target_slot }];
    });
    if (scope.links) scope.links = update(scope.links);
    if (scope.floatingLinks) scope.floatingLinks = update(scope.floatingLinks);
    if (!dropped.size) return;
    for (const node of scope.nodes) {
        if (node.inputs?.some((slot) => !keep(slot.link))) {
            node.inputs = node.inputs.map((slot) => keep(slot.link) ? slot : { ...slot, link: null });
        }
        if (node.outputs?.some((slot) => slot.links?.some((id) => !keep(id)))) {
            node.outputs = node.outputs.map((slot) => slot.links ? { ...slot, links: slot.links.filter(keep) } : slot);
        }
    }
    const prune = (slots) => slots.map((slot) => slot.linkIds ? { ...slot, linkIds: slot.linkIds.filter(keep) } : slot);
    for (const key of ["inputs", "outputs", "reroutes"]) if (scope[key]) scope[key] = prune(scope[key]);
    if (scope.extra) {
        scope.extra = { ...scope.extra };
        if (scope.extra.reroutes) scope.extra.reroutes = prune(scope.extra.reroutes);
        if (scope.extra.linkExtensions) scope.extra.linkExtensions = scope.extra.linkExtensions.filter(({ id }) => keep(id));
        if (scope.extra.linkPresentation) {
            scope.extra.linkPresentation = Object.fromEntries(Object.entries(scope.extra.linkPresentation).filter(([id]) => keep(id)));
        }
    }
}

function applyChoice(root, scopes, { graph, node, type }, choice) {
    const next = choice.value;
    if (graph.getNodeById(node.id) !== node) return 0;
    const scope = graph === root ? scopes[0] : scopes.find(({ id }) => id === graph.id);
    const index = scope?.nodes.findIndex((entry) => String(entry.id) === String(node.id) && entry.type === (type ?? node.type));
    if (index == null || index < 0) return 0;
    const entry = scope.nodes[index];
    const candidate = LiteGraph.createNode(next);
    if (!candidate) return 0;
    const links = incidentLinks(entry.id, scope.links, scope.floatingLinks);
    const result = replacement(entry, next, links, candidate);
    if ((result.resetsWidgets && !choice.resetsWidgets) || [...result.dropped].some((id) => !choice.dropped.has(id))) {
        throw new Error("连线或参数已变化，请复查后重新选择候选节点。");
    }
    scope.nodes[index] = result.data;
    updateLinks(scope, result);
    return 1;
}

function clearOrphans(scopes) {
    let count = 0;
    for (const scope of scopes) {
        const ids = new Set((scope.links ?? []).map((link) => String(Array.isArray(link) ? link[0] : link.id)));
        const hasLink = (id) => ids.has(String(id));
        for (const node of scope.nodes) {
            if (!orphanedSlots(node, hasLink)) continue;
            node.inputs = node.inputs?.map((slot) => ({ ...slot }));
            node.outputs = node.outputs?.map((slot) => ({ ...slot }));
            count += orphanedSlots(node, hasLink, true);
        }
    }
    return count;
}

async function openCopy(root, repair) {
    if (root !== app.rootGraph) return render();
    const toast = app.extensionManager.toast;
    try {
        const workflow = root.serialize();
        const scopes = workflowScopes(workflow);
        // The frontend may share serialized metadata with the live graph.
        for (const scope of scopes) scope.nodes = scope.nodes.map((node) => ({ ...node }));
        const count = repair(scopes);
        if (!count) {
            toast.info("没有可应用的修复，请复查。");
            return;
        }
        workflow.id = LiteGraph.uuidv4();
        const name = app.extensionManager.workflow.activeWorkflow?.filename ?? "工作流";
        hideCard();
        const result = await app.loadGraphData(workflow, true, true, `${name} - YXNode 修复`);
        if (result) toast.success(`已在修复副本中处理 ${count} 项`);
        else toast.warning("未能确认修复副本已打开。");
    } catch (error) {
        toast.error("无法打开修复副本", { description: error.message });
    }
}

function candidateList(root, issue, choices) {
    const list = element("ol");
    Object.assign(list.style, { display: "grid", gap: "6px", listStyle: "none", margin: "6px 0 0", padding: "0" });
    for (const [index, choice] of choices.entries()) {
        const row = element("li");
        Object.assign(row.style, { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" });
        const info = element("div");
        info.style.minWidth = "0";
        const similarity = `名称相似度 ${Math.round(Math.min(1, choice.score) * 100)}%`;
        info.append(element("div", `${index + 1}. ${choice.label}`),
            element("small", choice.details ? `${similarity} · ${choice.details}` : similarity));
        const replace = button("替换", () => openCopy(root, (scopes) => applyChoice(root, scopes, issue, choice)));
        replace.setAttribute("aria-label", `替换为 ${choice.label}`);
        replace.style.flexShrink = "0";
        row.append(info, replace);
        list.append(row);
    }
    return list;
}
function candidateModeNav(root) {
    const nav = element("nav");
    nav.setAttribute("aria-label", "候选节点初筛方式");
    Object.assign(nav.style, { display: "flex", gap: "4px", padding: "4px", marginBottom: "8px",
        borderBottom: "1px solid var(--border-color, GrayText)" });
    for (const [mode, label] of [["name", "按名称初筛"], ["interface", "按接口初筛"]]) {
        const tab = button(label, () => {
            if (candidateMode === mode) return;
            candidateMode = mode;
            render(root);
        });
        tab.setAttribute("aria-pressed", String(candidateMode === mode));
        Object.assign(tab.style, {
            padding: "5px 10px", border: "0",
            borderBottom: candidateMode === mode ? "2px solid var(--primary-color, #4da3ff)" : "2px solid transparent",
            background: "transparent", color: "inherit", opacity: candidateMode === mode ? "1" : "0.72",
        });
        nav.append(tab);
    }
    return nav;
}
function render(root = app.rootGraph) {
    const { panel, body, footer } = (card ??= createCard());
    const { issues, orphans } = scan(root);
    const candidates = new Map();
    const status = element("p", issues.length || orphans
        ? `缺失节点 ${issues.length} 项；悬空端口引用 ${orphans} 个。`
        : "未发现缺失节点或悬空端口引用。");
    body.replaceChildren(...(issues.length ? [candidateModeNav(root)] : []), status);
    for (const issue of issues) {
        const { graph, node, type } = issue;
        const row = element("article");
        Object.assign(row.style, { borderTop: "1px solid var(--border-color, GrayText)", padding: "0.65rem 0", overflowWrap: "anywhere" });
        const location = graph === root ? `#${node.id}` : `${graph.name} / #${node.id}`;
        row.append(element("p", `${location} ${node.title || node.type} · 缺失节点：${type}`));
        const choices = nodeChoices(node, type, graph, candidates, candidateMode);
        if (!choices.length) {
            const message = candidateMode === "interface"
                ? "没有可用的接口相似候选，或原/候选节点接口信息不足；可切换到名称初筛。"
                : "没有找到名称相近的本地节点。请安装原节点包或手动替换。";
            row.append(element("small", message));
        } else {
            row.append(candidateList(root, issue, choices));
        }
        body.append(row);
    }
    footer.hidden = !orphans;
    footer.replaceChildren(...(orphans
        ? [button(`清理 ${orphans} 个悬空引用并打开副本`, () => openCopy(root, clearOrphans))] : []));
    panel.style.display = "flex";
    keepCardOnScreen(panel);
}


app.registerExtension({
    name: "YXNode.WorkflowRepair",
    getCanvasMenuItems() {
        return [{ content: TITLE, callback: () => render() }];
    },
    beforeLoadGraph: hideCard,
    afterLoadGraph() {
        hideCard();
        const toast = app.extensionManager.toast;
        if (notice != null) toast.dismiss(notice);
        notice = undefined;
        const { issues, orphans } = scan(app.rootGraph);
        if (issues.length || orphans) {
            notice = toast.warning(TITLE, {
                description: `发现 ${issues.length} 项缺失和 ${orphans} 个悬空端口引用。`,
                action: { label: "查看修复建议", onClick: () => render() },
            });
        }
    },
});

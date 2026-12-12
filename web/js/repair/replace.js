import { slotMap } from "./match.js";
import { incidentLinks } from "./scan.js";

function comboValues(widget) {
    const options = widget.options;
    const values = options?.values;
    if (Array.isArray(values)) return values;
    return typeof values === "function" ? values.call(options, widget) ?? [] : [];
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
    if (!oldValues.length) return false;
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
        // A renamed widget is safe only if the value and destination are mutually unambiguous.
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

export function replacement(previous, type, links, candidate, isValidConnection) {
    const { shape } = candidate;
    const inputs = slotMap(previous.inputs, shape.inputs, links, "target", isValidConnection);
    const outputs = slotMap(previous.outputs, shape.outputs, links, "origin", isValidConnection);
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

export function applyChoice(scopes, { graphId, id, type }, choice, candidate, isValidConnection) {
    const scope = graphId == null ? scopes[0] : scopes.find((scope, index) => index > 0 && scope.id === graphId);
    const index = scope?.nodes.findIndex((entry) => String(entry.id) === String(id) && entry.type === type);
    if (index == null || index < 0 || !candidate) return 0;
    const entry = scope.nodes[index];
    const links = incidentLinks(entry.id, scope.links, scope.floatingLinks);
    const result = replacement(entry, choice.value, links, candidate, isValidConnection);
    if ((result.resetsWidgets && !choice.resetsWidgets) || [...result.dropped].some((id) => !choice.dropped.has(id))) {
        throw new Error("连线或参数已变化，请复查后重新选择候选节点。");
    }
    scope.nodes[index] = result.data;
    updateLinks(scope, result);
    return 1;
}

// The frontend may share serialized nodes, subgraph definitions and metadata with the live graph.
// Copy scope/node containers here; repair operations replace nested fields only when they change.
export function repairCopy(source, repair) {
    const copyScope = (scope) => ({ ...scope, nodes: scope.nodes.map((node) => ({ ...node })) });
    const workflow = copyScope(source);
    const subgraphs = source.definitions?.subgraphs;
    if (subgraphs) workflow.definitions = { ...source.definitions, subgraphs: subgraphs.map(copyScope) };
    const count = repair([workflow, ...(workflow.definitions?.subgraphs ?? [])]);
    return { workflow, count };
}

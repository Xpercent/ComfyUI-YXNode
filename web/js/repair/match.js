function words(value) {
    return value.normalize("NFKC").replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function pairs(text) {
    const result = new Set();
    for (let i = 1; i < text.length; i++) result.add(text.slice(i - 1, i + 1));
    return result;
}

function nodeNameMatcher(name) {
    const normalize = (tokens) => new Set(tokens.map((word) => /^(literal|primitive)$/.test(word) ? "constant" : word));
    const tokens = words(name);
    const source = normalize(tokens);
    const compact = tokens.join("");
    const sourcePairs = pairs(compact);
    return (value) => {
        const tokens = words(value);
        const text = tokens.join("");
        if (compact && compact === text) return 1;
        const target = normalize(tokens);
        let shared = 0;
        for (const word of target) if (source.has(word)) shared++;
        const similarity = shared / (source.size + target.size - shared || 1);
        if (!sourcePairs.size || similarity >= 0.5) return similarity;
        const other = pairs(text);
        let common = 0;
        for (const pair of other) if (sourcePairs.has(pair)) common++;
        return Math.max(similarity, common / (sourcePairs.size + other.size));
    };
}

function slotName(slot) {
    return words(slot.widget?.name ?? slot.name ?? "").join("");
}

function wildcard(type) {
    return !type || type === "*" || type === "0";
}

// Actual rewiring is stricter than interface scoring: never guess between ambiguous ports.
export function slotMap(previous = [], next = [], links, endpoint, isValidConnection) {
    const linked = new Map();
    for (const link of links) {
        const index = link[endpoint];
        if (index === null || !previous[index]) continue;
        if (!linked.has(index)) linked.set(index, []);
        linked.get(index).push(link.type);
    }
    const compatible = (from, to, types) => from.type === to.type || (
        isValidConnection(from.type, to.type) && types.every((type) =>
            isValidConnection(type, to.type) && (!wildcard(from.type) || !wildcard(type) || wildcard(to.type)))
    );
    const result = new Map();
    const used = new Set();
    for (const [index, types] of linked) {
        const name = slotName(previous[index]);
        if (!name) continue;
        const slot = next.findIndex((to, i) => !used.has(i) && name === slotName(to) && compatible(previous[index], to, types));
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

export function interfaceScore(previous, shape, isValidConnection) {
    let matched = 0;
    let total = 0;
    for (const key of ["inputs", "outputs"]) {
        const oldSlots = previous[key] ?? [];
        const nextSlots = shape[key] ?? [];
        if (!oldSlots.length) continue;
        const edges = oldSlots.map((from) => {
            const name = slotName(from);
            const options = [];
            for (const [index, to] of nextSlots.entries()) {
                const sameType = from.type === to.type;
                if (!sameType && !isValidConnection(from.type, to.type)) continue;
                options.push({ index, score: (name && name === slotName(to) ? 2 : 0) + Number(sameType) });
            }
            return options.sort((a, b) => b.score - a.score);
        });
        // Augment earlier assignments so a flexible slot cannot block a more specific one.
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

export function nodeChoices(previous, missingType, { mode, entries, isValidConnection, preview }) {
    const byInterface = mode === "interface";
    if (byInterface && !previous.inputs?.length && !previous.outputs?.length) return [];
    const match = nodeNameMatcher(missingType);
    const nameScore = (type, title) => title && title !== type ? Math.max(match(type), match(title)) : match(type);
    const nearby = [];
    for (const [type, ctor] of entries) {
        let score;
        if (byInterface) {
            const shape = nodeDataShape(ctor);
            if (!shape) continue;
            score = interfaceScore(previous, shape, isValidConnection);
            if (!score) continue;
        } else {
            score = nameScore(type, ctor.title);
            if (score < 0.18) continue;
        }
        nearby.push({ type, title: ctor.title, score });
    }
    nearby.sort((a, b) => b.score - a.score);
    const choices = [];
    for (const { type, title, score } of nearby.slice(0, byInterface ? 32 : 24)) {
        const result = preview(type);
        if (!result) continue;
        const { data, dropped, resetsWidgets } = result;
        const interfaces = interfaceScore(previous, data, isValidConnection);
        if (byInterface && !interfaces) continue;
        const label = title && title !== type ? `${title} (${type})` : type;
        choices.push({ value: type, label, dropped, resetsWidgets, interfaces, score: byInterface ? nameScore(type, title) : score });
    }
    const compareMode = byInterface
        ? (a, b) => b.interfaces - a.interfaces || b.score - a.score
        : (a, b) => b.score - a.score || b.interfaces - a.interfaces;
    return choices.sort((a, b) => a.dropped.size - b.dropped.size || compareMode(a, b)).slice(0, 6);
}

const MODEL_FILE = /\.(?:safetensors|sft|pt|pth|bin|ckpt|gguf)$/i;

const MANAGER = "Lora Loader (LoraManager)";
const POWER = "Power Lora Loader (rgthree)";
const MODEL_ONLY = "LoraLoaderModelOnly";
const LORA_INPUTS = new Map([
    [MANAGER, /^loras$/],
    [POWER, /^lora_/],
    ["LoraLoader", /^(?:lora_name|strength_model|strength_clip)$/],
    [MODEL_ONLY, /^(?:lora_name|strength_model)$/],
]);
// LiteGraph's serialized execution modes.
const NEVER = 2;
const BYPASS = 4;
const STRENGTH_FORMAT = new Intl.NumberFormat("en-US", { useGrouping: false, maximumSignificantDigits: 21 });

function readRows(node, type, saved) {
    const widgets = node.widgets ?? [];
    const named = saved.widgets_values_named;
    const values = saved.widgets_values ?? [];
    const read = (name, index) => {
        const widget = widgets.find((entry) => entry.name === name);
        return widget ? widget.value : named?.[name] ?? values[index];
    };
    if (type === MANAGER) {
        const rows = read("loras") ?? values.find(Array.isArray);
        return Array.isArray(rows) ? rows.filter((row) => row?.active) : [];
    }
    if (type === POWER) {
        const live = widgets.filter(({ name }) => name.startsWith("lora_"));
        const rows = live.length ? live.map(({ value }) => value) : named ? Object.values(named) : values;
        return rows.filter((row) => row?.on && row.lora !== "None").map(({ lora, strength, strengthTwo }) =>
            ({ name: lora, strength, clipStrength: strengthTwo ?? strength }));
    }
    const name = read("lora_name", 0);
    if (!name || name === "None") return [];
    return [{ name, strength: read("strength_model", 1), clipStrength: type === MODEL_ONLY ? 0 : read("strength_clip", 2) }];
}

// For extraction, visit only reachable, enabled subgraphs in workflow order.
export function collectLoras(root) {
    const entries = new Map();
    const conflicts = new Set();
    const visited = new Set();
    let linked = 0;

    function visit(graph) {
        if (visited.has(graph)) return;
        visited.add(graph);
        for (const node of graph.nodes) {
            const saved = node.last_serialization ?? node;
            const mode = node.mode ?? saved.mode;
            if (mode === NEVER || mode === BYPASS) continue;
            const type = saved.type ?? node.type ?? node.comfyClass;
            const child = graph.subgraphs?.get(type) ?? root.subgraphs?.get(type);
            if (child) {
                visit(child);
                continue;
            }
            const loraInputs = LORA_INPUTS.get(type);
            if (!loraInputs) continue;
            const inputs = node.inputs ?? saved.inputs;
            if (inputs?.some(({ name, link }) => link != null && loraInputs.test(name))) {
                linked++;
                continue;
            }
            for (const row of readRows(node, type, saved)) {
                if (typeof row.name !== "string" || !row.name) continue;
                const path = row.name.replaceAll("\\", "/");
                const name = type === MANAGER ? path : path.replace(MODEL_FILE, "");
                const strength = Number(row.strength);
                const clipStrength = Number(row.clipStrength ?? row.strength);
                if (!name || !Number.isFinite(strength) || !Number.isFinite(clipStrength) || (!strength && !clipStrength)) continue;
                const prior = entries.get(name);
                if (prior) {
                    if (prior.strength !== strength || prior.clipStrength !== clipStrength) conflicts.add(name);
                    continue;
                }
                const entry = { name, strength, clipStrength, active: true, expanded: strength !== clipStrength };
                for (const key of ["lbw", "curve"]) if (row[key] != null) entry[key] = structuredClone(row[key]);
                entries.set(name, entry);
            }
        }
    }
    visit(root);
    return { entries, conflicts, linked };
}

export function addLoader(root, rows, createNode) {
    const node = createNode(MANAGER);
    const text = node?.widgets?.find(({ name }) => name === "text");
    const loras = node?.widgets?.find(({ name }) => name === "loras");
    if (!text || !loras) throw new Error("未找到可用的 LoRA Manager 加载器，请安装或更新 LoRA Manager。");

    // The backend loads rows; matching tags keep them present on workflow reload.
    text.value = rows.map(({ name, strength, clipStrength }) =>
        `<lora:${name}:${STRENGTH_FORMAT.format(strength)}:${STRENGTH_FORMAT.format(clipStrength)}>`).join(" ");
    loras.value = rows;

    let right = -Infinity;
    let top = Infinity;
    for (const existing of root.nodes) {
        right = Math.max(right, existing.pos[0] + existing.size[0]);
        top = Math.min(top, existing.pos[1]);
    }
    node.pos = [right + 48, top];
    root.beforeChange();
    try {
        root.add(node);
    } finally {
        root.afterChange();
    }
    return node;
}

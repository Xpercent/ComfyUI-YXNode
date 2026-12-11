import { app } from "../../../scripts/app.js";

const MANAGER = "Lora Loader (LoraManager)";
const POWER = "Power Lora Loader (rgthree)";
const OFFICIAL = ["LoraLoader", "LoraLoaderModelOnly"];
const MODEL_EXTENSION = /\.(?:safetensors|sft|ckpt|pt|pth|bin|gguf)$/i;
const BYPASS = 4;
const STRENGTH_FORMAT = new Intl.NumberFormat("en-US", { useGrouping: false, maximumSignificantDigits: 21 });

function readRows(node, type, saved) {
    const named = saved?.widgets_values_named;
    const values = saved?.widgets_values ?? [];
    const widgets = node.widgets ?? [];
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
    return [{ name, strength: read("strength_model", 1), clipStrength: type === "LoraLoaderModelOnly" ? 0 : read("strength_clip", 2) }];
}

function collect(root) {
    const entries = new Map();
    const conflicts = new Set();
    const visited = new Set();
    let linked = 0;
    function visit(graph) {
        if (visited.has(graph)) return;
        visited.add(graph);
        for (const node of graph.nodes) {
            const saved = node.last_serialization;
            const mode = node.mode ?? saved?.mode;
            if (mode === LiteGraph.NEVER || mode === BYPASS) continue;
            const type = saved?.type ?? node.type;
            const subgraph = root.subgraphs.get(type);
            if (subgraph) {
                visit(subgraph);
                continue;
            }
            const relevantInputs = type === MANAGER ? ["loras"] : OFFICIAL.includes(type)
                ? ["lora_name", "strength_model", "strength_clip"] : null;
            if (!relevantInputs && type !== POWER) continue;
            if (relevantInputs && (node.inputs ?? saved?.inputs)?.some(({ name, link }) => link != null && relevantInputs.includes(name))) {
                linked++;
                continue;
            }
            for (const row of readRows(node, type, saved)) {
                if (typeof row.name !== "string" || !row.name) continue;
                const path = row.name.replaceAll("\\", "/");
                const name = type === MANAGER ? path : path.replace(MODEL_EXTENSION, "");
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

function addLoader(root, rows) {
    const node = LiteGraph.createNode(MANAGER);
    const text = node?.widgets?.find(({ name }) => name === "text");
    const loras = node?.widgets?.find(({ name }) => name === "loras");
    if (!text || !loras) throw new Error("未找到可用的 LoRA Manager 加载器，请安装或更新 LoRA Manager。");

    // The backend loads rows; the matching tags keep them present on workflow reload.
    text.value = rows.map(({ name, strength, clipStrength }) =>
        `<lora:${name}:${STRENGTH_FORMAT.format(strength)}:${STRENGTH_FORMAT.format(clipStrength)}>`).join(" ");
    loras.value = rows;

    // Use free space to the right of the existing workflow instead of covering its nodes.
    let right = -Infinity;
    let top = Infinity;
    for (const existing of root.nodes) {
        right = Math.max(right, existing.pos[0] + existing.size[0]);
        top = Math.min(top, existing.pos[1]);
    }
    node.pos = [right + 48, top];
    root.beforeChange();
    root.add(node);
    root.afterChange();
    if (app.canvas?.graph === root) app.canvas.centerOnNode?.(node);
    return node;
}

export function renderExtraction(panel) {
    const toolbar = document.createElement("div");
    toolbar.className = "yxnode-sidebar-toolbar";
    const extract = document.createElement("button");
    extract.type = "button";
    extract.textContent = "提取并添加 LoRA 加载器";
    toolbar.append(extract);
    const status = document.createElement("p");
    status.className = "yxnode-sidebar-status";
    status.setAttribute("role", "status");
    status.textContent = "从当前工作流提取已启用的 LoRA。新增节点不会自动连线，原节点和连线保持不变。";
    extract.addEventListener("click", () => {
        try {
            const root = app.rootGraph;
            const { entries, conflicts, linked } = collect(root);
            const lines = [];
            if (entries.size) {
                const node = addLoader(root, [...entries.values()]);
                lines.push(`已在主画布添加 LoRA Manager 加载器 #${node.id}，写入 ${entries.size} 个 LoRA。`);
            } else {
                lines.push("未找到可提取的 LoRA，没有添加节点。");
            }
            if (conflicts.size) lines.push(`同名 LoRA 权重不同，已保留首次出现的配置：${[...conflicts].join("、")}。`);
            if (linked) lines.push(`已跳过 ${linked} 个 LoRA 值由连线决定的加载器。`);
            status.textContent = lines.join(" ");
        } catch (error) {
            status.textContent = error.message;
        }
    });
    panel.replaceChildren(toolbar, status);
}

// The Issues panel knows which widgets are missing. Input names only fill gaps in its folder metadata.
const INPUT_FOLDERS = new Map(Object.entries({
    unet: "diffusion_models", unet_name: "diffusion_models", checkpoint: "checkpoints", ckpt_name: "checkpoints",
    clip: "text_encoders", clip_name: "text_encoders", vae: "vae", vae_name: "vae", lora_name: "loras",
    control_net_name: "controlnet", style_model_name: "style_models", gligen_name: "gligen",
    audio_encoder_name: "audio_encoders",
}));
const LORA_MANAGER = "Lora Loader (LoraManager)";
const LORA_EXTENSIONS = [".safetensors", ".ckpt", ".pt", ".bin"];
const INACTIVE_MODES = new Set([2, 4]);


function candidateKey(category, path) {
    if (category === "loras") {
        const extension = LORA_EXTENSIONS.find((suffix) => path.toLowerCase().endsWith(suffix));
        if (extension) path = path.slice(0, -extension.length);
    }
    return `${category}\0${path}`;
}

function categoryFor({ directory, widgetName }) {
    if (directory === "unet") return "diffusion_models";
    if (directory === "clip") return "text_encoders";
    if (directory) return directory;
    if (/^clip_name\d+$/.test(widgetName)) return "text_encoders";
    return INPUT_FOLDERS.get(widgetName) ?? null;
}

function managerLoraNames(rootGraph) {
    const names = new Set();
    const visited = new Set();
    function visit(graph) {
        if (!graph || visited.has(graph)) return;
        visited.add(graph);
        for (const node of graph.nodes ?? []) {
            const saved = node.last_serialization ?? node;
            if (INACTIVE_MODES.has(node.mode ?? saved.mode)) continue;
            const type = saved.type ?? node.type ?? node.comfyClass;
            const child = graph.subgraphs?.get(type) ?? rootGraph.subgraphs?.get(type);
            if (child) {
                visit(child);
                continue;
            }
            if (type !== LORA_MANAGER) continue;
            const inputs = node.inputs ?? saved.inputs;
            if (inputs?.some(({ name, link }) => name === "loras" && link != null)) continue;
            const values = saved.widgets_values ?? [];
            const rows = node.widgets?.find(({ name }) => name === "loras")?.value
                ?? saved.widgets_values_named?.loras ?? values.find(Array.isArray);
            if (!Array.isArray(rows)) continue;
            for (const row of rows) {
                if (!row?.active || typeof row.name !== "string") continue;
                const name = row.name.trim().replaceAll("\\", "/");
                if (name && name !== "None") names.add(name);
            }
        }
    }
    visit(rootGraph);
    return names;
}

export async function missingModels(app) {
    if (typeof app.refreshMissingModels !== "function") {
        throw new Error("当前 ComfyUI 前端没有缺失模型检测接口，请更新前端。");
    }
    const { confirmedCandidates } = await app.refreshMissingModels({ silent: true });
    const items = confirmedCandidates.filter((item) => item.isMissing === true).map((item) => ({
        path: item.name.replaceAll("\\", "/"), category: categoryFor(item), hint: item.url,
    }));
    const known = new Set(items.map(({ category, path }) => candidateKey(category, path)));
    for (const path of managerLoraNames(app.rootGraph)) {
        const key = candidateKey("loras", path);
        if (known.has(key)) continue;
        known.add(key);
        items.push({ path, category: "loras", managerName: true });
    }
    return items;
}


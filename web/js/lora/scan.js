export const MODEL_FILE = /\.(?:safetensors|sft|pt|pth|bin|ckpt|gguf)$/i;
const LORA = /lora|locon/i;

// Downloads check file references even in unused subgraphs and disabled stacks.
export function workflowLoras(root) {
    const names = new Set();
    function collect(value) {
        if (typeof value === "string") {
            if (MODEL_FILE.test(value)) names.add(value.replaceAll("\\", "/"));
        } else if (value && typeof value === "object") {
            for (const entry of Array.isArray(value) ? value : Object.values(value)) collect(entry);
        }
    }

    const graphs = new Set([root]);
    for (const graph of graphs) {
        for (const child of graph?.subgraphs?.values() ?? []) graphs.add(child);
        for (const node of graph?.nodes ?? []) {
            const saved = node.last_serialization;
            const loader = LORA.test(saved?.type ?? node.comfyClass ?? node.type);
            for (const widget of node.widgets ?? []) {
                if (loader || LORA.test(widget.name)) collect(widget.value);
            }
            if (loader && !node.widgets?.length) {
                collect(saved?.widgets_values ?? node.widgets_values ?? saved?.widgets_values_named ?? node.widgets_values_named);
            }
        }
    }
    return [...names];
}

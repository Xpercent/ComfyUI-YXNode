import { app } from "../../../../scripts/app.js";
import { addLoader, collectLoras } from "./loaders.js";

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
            const { entries, conflicts, linked } = collectLoras(root);
            const lines = [];
            if (entries.size) {
                const node = addLoader(root, [...entries.values()], (type) => LiteGraph.createNode(type));
                if (app.canvas?.graph === root) app.canvas.centerOnNode?.(node);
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

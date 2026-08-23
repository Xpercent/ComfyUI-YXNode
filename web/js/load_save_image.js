const { app } = window.comfyAPI.app;
const { api } = window.comfyAPI.api;

const NODE_TYPE = "LoadSaveImage";
const PATH_UPDATED_EVENT = "yxnode.load-save-image.path-updated";

function canonicalPath(path, annotation) {
    const clean = String(path || "")
        .replace(/\s*\[(?:input|output|temp)\]/gi, "")
        .trim();
    return `${clean} [${annotation}]`;
}

function getNode(nodeId) {
    const numericId = Number(nodeId);
    return app.graph?.getNodeById?.(Number.isNaN(numericId) ? nodeId : numericId);
}

function setPath(node, path) {
    const widget = node?.widgets?.find((item) => item.name === "load_path");
    if (!widget || typeof path !== "string") return;
    const annotation = path.match(/\[(input|output|temp)\]/i)?.[1] || "input";
    const normalized = canonicalPath(path, annotation);
    widget.value = normalized;
    widget.callback?.(normalized, app.canvas, node);
    node.graph?.change?.();
    node.setDirtyCanvas?.(true, true);
}

api.addEventListener(PATH_UPDATED_EVENT, ({ detail }) => {
    const node = getNode(detail?.node_id);
    if (node?.type === NODE_TYPE) setPath(node, detail.path);
});

function createFilePicker(node) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif,image/bmp";
    input.style.display = "none";
    document.body.append(input);
    input.addEventListener("change", async () => {
        const file = input.files?.[0];
        if (!file) return;
        const body = new FormData();
        body.append("image", file, file.name);
        try {
            const response = await api.fetchApi("/upload/image", {
                method: "POST",
                body,
            });
            if (!response.ok) throw new Error(`图像上传失败：${response.status}`);
            const result = await response.json();
            const subfolder = result.subfolder ? `${result.subfolder}/` : "";
            setPath(node, canonicalPath(`${subfolder}${result.name}`, result.type || "input"));
        } catch (error) {
            window.alert(error.message);
        } finally {
            input.value = "";
        }
    });
    return input;
}

app.registerExtension({
    name: "YXNode.LoadSaveImage",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_TYPE) return;
        const originalOnNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            originalOnNodeCreated?.apply(this, arguments);
            const picker = createFilePicker(this);
            const button = this.addWidget("button", "选择图像", null, () => picker.click());
            button.options = { ...(button.options || {}), serialize: false };
            this.serialize_widgets = true;
            const pathWidget = this.widgets?.find((item) => item.name === "load_path");
            if (pathWidget?.value) setPath(this, pathWidget.value);
            this.setSize?.([
                Math.max(this.size[0], 310),
                Math.max(this.size[1], 190),
            ]);
        };
    },
});

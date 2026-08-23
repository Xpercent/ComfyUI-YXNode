const { app } = window.comfyAPI.app;
const { api } = window.comfyAPI.api;

const NODE_TYPE = "LoadSaveImage";
const PATH_UPDATED_EVENT = "yxnode.load-save-image.path-updated";

function canonicalPath(path) {
    return String(path || "")
        .replace(/\s*\[(?:input|output|temp)\]/gi, "")
        .trim();
}

function previewParts(path) {
    const clean = canonicalPath(path);
    const slash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
    if (slash < 0) return { filename: clean, subfolder: "" };
    return {
        filename: clean.slice(slash + 1),
        subfolder: clean.slice(0, slash).replaceAll("\\", "/"),
    };
}

function restorePreview(node) {
    const path = node?.widgets?.find((item) => item.name === "load_path")?.value;
    if (!path || /^([a-z]+:)?[\\/]/i.test(path)) return;
    const { filename, subfolder } = previewParts(path);
    if (!filename) return;

    const types = ["output", "input", "temp"];
    let index = 0;
    const image = new Image();
    const tryNext = () => {
        if (index >= types.length) {
            node.imgs = undefined;
            node.setDirtyCanvas?.(true, true);
            return;
        }
        const type = types[index++];
        const query = new URLSearchParams({
            filename,
            subfolder,
            type,
            rand: String(Date.now()),
        });
        image.src = api.apiURL(`/view?${query.toString()}`);
    };
    image.onload = () => {
        node.imgs = [image];
        node.imageIndex = null;
        node.setDirtyCanvas?.(true, true);
    };
    image.onerror = tryNext;
    tryNext();
}

function getNode(nodeId) {
    const numericId = Number(nodeId);
    return app.graph?.getNodeById?.(Number.isNaN(numericId) ? nodeId : numericId);
}

function setPath(node, path) {
    const widget = node?.widgets?.find((item) => item.name === "load_path");
    if (!widget || typeof path !== "string") return;
    const normalized = canonicalPath(path);
    widget.value = normalized;
    widget.callback?.(normalized, app.canvas, node);
    restorePreview(node);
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
            setPath(node, canonicalPath(`${subfolder}${result.name}`));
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

        const originalOnConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            originalOnConfigure?.apply(this, arguments);
            setTimeout(() => restorePreview(this), 0);
        };
    },
});

const { app } = window.comfyAPI.app;
const { api } = window.comfyAPI.api;

const NODE_TYPE = "LoadSaveImage";
const PATH_UPDATED_EVENT = "yxnode.load-save-image.path-updated";
const LEGACY_EXTENSIONS = new Set(["png", "jpg", "webp"]);
const YX_NODE_TYPES = new Set([
    "JoinStringMulti",
    "CLIPTextEncodePositiveNegative",
    "YXKSampler",
    "PersistentTextPassthrough",
    "LoadSaveImage",
    "RegexText",
    "WorkflowPresets",
]);

function pathPreview(path) {
    const clean = String(path || "").trim().replaceAll("\\", "/");
    if (!clean || /^([a-z]+:)?\//i.test(clean)) return null;
    const slash = clean.lastIndexOf("/");
    return {
        filename: slash < 0 ? clean : clean.slice(slash + 1),
        subfolder: slash < 0 ? "" : clean.slice(0, slash),
        type: null,
    };
}

function loadPreview(node, preview) {
    if (!preview?.filename) return;
    const types = preview.type ? [preview.type] : ["input", "output", "temp"];
    let index = 0;
    const image = new Image();
    const tryNext = () => {
        if (index >= types.length) {
            node.imgs = undefined;
            node.setDirtyCanvas?.(true, true);
            return;
        }
        const query = new URLSearchParams({
            filename: preview.filename,
            subfolder: preview.subfolder || "",
            type: types[index++],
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

function restorePreview(node) {
    const widget = node?.widgets?.find((item) => item.name === "load_path");
    const preview = node?.properties?.yxLoadSavePreview || pathPreview(widget?.value);
    loadPreview(node, preview);
}

function getNode(nodeId) {
    const numericId = Number(nodeId);
    return app.graph?.getNodeById?.(Number.isNaN(numericId) ? nodeId : numericId);
}

function setPath(node, path, preview = null) {
    const widget = node?.widgets?.find((item) => item.name === "load_path");
    if (!widget || typeof path !== "string") return;
    const normalized = path.trim();
    widget.value = normalized;
    widget.callback?.(normalized, app.canvas, node);
    node.properties ||= {};
    node.properties.yxLoadSavePreview = preview || pathPreview(normalized);
    restorePreview(node);
    node.graph?.change?.();
    node.setDirtyCanvas?.(true, true);
}

api.addEventListener(PATH_UPDATED_EVENT, ({ detail }) => {
    const node = getNode(detail?.node_id);
    if (node?.type === NODE_TYPE) setPath(node, detail.path, detail.preview);
});

function createFilePicker(node) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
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
            const relative = result.subfolder
                ? `${result.subfolder}/${result.name}`
                : result.name;
            setPath(node, relative, {
                filename: result.name,
                subfolder: result.subfolder || "",
                type: "input",
            });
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
        if (YX_NODE_TYPES.has(nodeData.name)) {
            nodeData.python_module = "nodes";
            nodeData.category = "YXNode";
        }
        if (nodeData.name !== NODE_TYPE) return;

        const originalOnNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            originalOnNodeCreated?.apply(this, arguments);
            const picker = createFilePicker(this);
            const button = this.addWidget("button", "选择图像", null, () => picker.click());
            button.options = { ...(button.options || {}), serialize: false };
            this.serialize_widgets = true;
            this.setSize?.([
                Math.max(this.size[0], 310),
                Math.max(this.size[1], 190),
            ]);
            setTimeout(() => restorePreview(this), 0);
        };

        const originalOnConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (info) {
            // Older releases serialized filename_prefix, extension, load_path.
            // The official PNG-only save behavior no longer has extension.
            if (
                Array.isArray(info?.widgets_values) &&
                info.widgets_values.length >= 3 &&
                LEGACY_EXTENSIONS.has(String(info.widgets_values[1]).toLowerCase())
            ) {
                info.widgets_values.splice(1, 1);
            }
            originalOnConfigure?.apply(this, arguments);
            setTimeout(() => restorePreview(this), 0);
        };

        const originalOnExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            originalOnExecuted?.apply(this, arguments);
            const path = Array.isArray(message?.load_path)
                ? message.load_path[0]
                : message?.load_path;
            const preview = Array.isArray(message?.images)
                ? message.images.at(-1)
                : null;
            if (typeof path === "string") setPath(this, path, preview);
        };
    },
});

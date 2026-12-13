import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const pendingPreviews = new WeakMap();

function clearPreview(node) {
    pendingPreviews.delete(node);
    node.imgs = undefined;
    node.imageIndex = null;
    node.setDirtyCanvas?.(true, true);
}

function loadPreview(node, saved) {
    if (!saved?.filename) return;

    clearPreview(node);
    const types = saved.type ? [saved.type] : ["input", "output", "temp"];
    let index = 0;
    const image = new Image();
    const pending = { image };
    pendingPreviews.set(node, pending);

    const tryNext = () => {
        if (pendingPreviews.get(node) !== pending) return;
        if (index === types.length) {
            clearPreview(node);
            return;
        }
        const query = new URLSearchParams({
            filename: saved.filename,
            subfolder: saved.subfolder || "",
            type: types[index++],
            rand: String(Date.now()),
        });
        image.src = api.apiURL(`/view?${query.toString()}`);
    };

    image.onload = () => {
        if (pendingPreviews.get(node) !== pending) return;
        pendingPreviews.delete(node);
        node.imgs = [image];
        node.imageIndex = null;
        node.setDirtyCanvas?.(true, true);
    };
    image.onerror = tryNext;
    tryNext();
}

app.registerExtension({
    name: "YXNode.LoadSaveImagePreview",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "LoadSaveImage") return;

        nodeData.input.optional.upload = ["IMAGEUPLOAD", { imageInputName: "load_image" }];

        const originalCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = originalCreated?.apply(this, arguments);
            const file = this.widgets.find((widget) => widget.name === "load_image");
            file.hidden = true;
            file.options = {
                ...file.options,
                surfaces: { canvas: "never", vueNode: "never", panel: "never" },
            };
            file.serializeValue = (executableNode) => {
                const slot = executableNode.inputs.findIndex((input) => input.name === "image");
                if (slot !== -1 && executableNode.resolveInput(slot)) return undefined;
                return file.value || undefined;
            };

            const upload = this.widgets.find((widget) => widget.name === "upload");
            upload.options = {
                ...upload.options,
                surfaces: { ...upload.options?.surfaces, vueNode: "shown" },
            };

            const preview = this.addWidget("text", "__yx_saved_preview", "", () => {}, {
                serialize: false,
            });
            preview.hidden = true;
            preview.serialize = true;
            this.__yxSavedPreviewWidget = preview;
            const originalCallback = file.callback;
            const node = this;
            file.callback = function () {
                preview.value = "";
                clearPreview(node);
                return originalCallback?.apply(this, arguments);
            };

            return result;
        };

        const originalExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            const result = originalExecuted?.apply(this, arguments);
            const saved = message?.images?.[0];
            const preview = this.__yxSavedPreviewWidget;
            if (preview) {
                preview.value = saved?.filename ? JSON.stringify(saved) : "";
                if (saved?.filename) loadPreview(this, saved);
                else clearPreview(this);
            }
            return result;
        };

        const originalConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const result = originalConfigure?.apply(this, arguments);
            let saved;
            try {
                saved = JSON.parse(this.__yxSavedPreviewWidget?.value || "null");
            } catch {
                saved = null;
            }
            if (saved?.filename) loadPreview(this, saved);
            else clearPreview(this);
            return result;
        };
    },
});

import { app } from "../../../scripts/app.js";

const restoringPreviews = new WeakMap();

function cancelRestore(node) {
    const pending = restoringPreviews.get(node);
    if (!pending) return;
    node.isLoading = pending.wasLoading;
    restoringPreviews.delete(node);
}

function nodeOutputKey(node) {
    const { graph, id } = node;
    return graph.isRootGraph ? String(id) : `${graph.id}:${id}`;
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
                cancelRestore(node);
                return originalCallback?.apply(this, arguments);
            };

            return result;
        };

        const originalExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            const result = originalExecuted?.apply(this, arguments);
            const saved = message?.images?.[0];
            if (saved && this.__yxSavedPreviewWidget) {
                this.__yxSavedPreviewWidget.value = JSON.stringify(saved);
                cancelRestore(this);
            }
            return result;
        };

        const originalConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            cancelRestore(this);
            const result = originalConfigure?.apply(this, arguments);
            const preview = this.__yxSavedPreviewWidget;
            if (!preview?.value) return result;
            const serialized = preview.value;

            let saved;
            try {
                saved = JSON.parse(serialized);
            } catch {
                return result;
            }
            if (!saved?.filename) return result;

            const pending = { wasLoading: this.isLoading };
            this.isLoading = true;
            restoringPreviews.set(this, pending);
            requestAnimationFrame(() => {
                if (restoringPreviews.get(this) !== pending) return;
                cancelRestore(this);
                if (!this.graph || preview.value !== serialized) return;
                app.nodeOutputs[nodeOutputKey(this)] = { images: [saved] };
                this.graph.setDirtyCanvas(true, true);
            });
            return result;
        };
    },
});

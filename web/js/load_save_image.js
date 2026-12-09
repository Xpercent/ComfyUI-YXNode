import { app } from "../../../scripts/app.js";

const outputSuffix = " [output]";
const restoringPreviews = new WeakSet();

function nodeOutputKey(node) {
    const { graph, id } = node;
    return graph.isRootGraph ? String(id) : `${graph.id}:${id}`;
}

function getFileWidget(node) {
    return node.widgets.find((widget) => widget.name === "load_image");
}

function addFileOption(file, value) {
    const values = file.options.values;
    if (!values.includes(value)) file.options.values = [...values, value];
}

app.registerExtension({
    name: "YXNode.LoadSaveImagePreview",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "LoadSaveImage") return;

        // The combo is optional even when no IMAGE is connected.
        nodeData.input.optional.upload = ["IMAGEUPLOAD", { imageInputName: "load_image" }];

        const originalCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = originalCreated?.apply(this, arguments);
            const preview = this.addWidget("text", "__yx_saved_preview", "", () => {}, {
                serialize: false,
            });
            preview.hidden = true;
            preview.serialize = true;
            this.__yxSavedPreviewWidget = preview;

            const upload = this.widgets.find((widget) => widget.name === "upload");
            upload.options = {
                ...upload.options,
                surfaces: { ...upload.options.surfaces, vueNode: "shown" },
            };

            const node = this;
            const file = getFileWidget(node);
            file.options.getOptionLabel = (value) =>
                value?.endsWith(outputSuffix)
                    ? value.slice(value.lastIndexOf("/") + 1, -outputSuffix.length)
                    : value ?? "";
            file.serializeValue = (executableNode) => {
                const slot = executableNode.inputs.findIndex((input) => input.name === "image");
                if (slot !== -1 && executableNode.resolveInput(slot)) return undefined;
                return file.value || undefined;
            };
            const originalCallback = file.callback;
            file.callback = function () {
                preview.value = "";
                if (file.value) return originalCallback?.apply(this, arguments);
                node.imgs = undefined;
                node.images = undefined;
                if (node.graph) {
                    delete app.nodeOutputs[nodeOutputKey(node)];
                    node.graph.setDirtyCanvas(true, true);
                }
            };
            return result;
        };

        const originalExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            originalExecuted?.apply(this, arguments);
            const saved = message?.images?.[0];
            if (!saved || !this.__yxSavedPreviewWidget) return;

            this.__yxSavedPreviewWidget.value = JSON.stringify(saved);
            restoringPreviews.delete(this);

            const selection = message.load_image?.[0];
            if (selection) {
                const file = getFileWidget(this);
                addFileOption(file, selection);
                file.value = selection;
                this.graph?.setDirtyCanvas(true, true);
            }
        };

        const originalConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const result = originalConfigure?.apply(this, arguments);
            const file = getFileWidget(this);
            if (file.value?.endsWith(outputSuffix)) addFileOption(file, file.value);

            const preview = this.__yxSavedPreviewWidget;
            if (!preview?.value || restoringPreviews.has(this)) return result;
            const serialized = preview.value;

            let saved;
            try {
                saved = JSON.parse(serialized);
            } catch {
                return result;
            }
            if (!saved?.filename) return result;

            // The upload widget initializes its input preview on the same frame.
            const wasLoading = this.isLoading;
            this.isLoading = true;
            restoringPreviews.add(this);
            requestAnimationFrame(() => {
                this.isLoading = wasLoading;
                if (!restoringPreviews.delete(this) || !this.graph || preview.value !== serialized) return;
                app.nodeOutputs[nodeOutputKey(this)] = { images: [saved] };
                this.graph.setDirtyCanvas(true, true);
            });
            return result;
        };
    },
});

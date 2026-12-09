import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const extensionName = "YXNode.LoadSaveImagePreview";

app.registerExtension({
    name: extensionName,
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "LoadSaveImage") return;

        const originalCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = originalCreated?.apply(this, arguments);
            const preview = this.addWidget("text", "__yx_saved_preview", "", () => {});
            preview.hidden = true;
            preview.serialize = true;
            this.__yxSavedPreviewWidget = preview;
            this.setSize([Math.max(this.size[0], 280), Math.max(this.size[1], 250)]);
            this.__yxPreviewImage = null;
            return result;
        };

        const originalExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            originalExecuted?.apply(this, arguments);
            const saved = message?.images?.[0];
            if (!saved || !this.__yxSavedPreviewWidget) return;

            this.__yxSavedPreviewWidget.value = JSON.stringify(saved);
            this.__yxPreviewImage = null;
            const query = new URLSearchParams({
                filename: saved.filename,
                subfolder: saved.subfolder ?? "",
                type: saved.type ?? "output",
            });
            const image = new Image();
            image.onload = () => {
                this.__yxPreviewImage = image;
                app.graph.setDirtyCanvas(true, false);
            };
            image.src = api.apiURL(`/view?${query.toString()}`);
            app.graph.setDirtyCanvas(true, false);
        };

        const originalDraw = nodeType.prototype.onDrawForeground;
        nodeType.prototype.onDrawForeground = function (ctx) {
            originalDraw?.apply(this, arguments);
            let image = this.__yxPreviewImage;
            if (!image && this.__yxSavedPreviewWidget?.value) {
                try {
                    const saved = JSON.parse(this.__yxSavedPreviewWidget.value);
                    const query = new URLSearchParams({
                        filename: saved.filename,
                        subfolder: saved.subfolder ?? "",
                        type: saved.type ?? "output",
                    });
                    image = new Image();
                    image.onload = () => {
                        this.__yxPreviewImage = image;
                        app.graph.setDirtyCanvas(true, false);
                    };
                    image.src = api.apiURL(`/view?${query.toString()}`);
                    this.__yxPreviewImage = image;
                } catch {
                    return;
                }
            }
            if (!image?.complete || !image.naturalWidth) return;

            const margin = 10;
            const top = 58;
            const width = this.size[0] - margin * 2;
            const height = this.size[1] - top - margin;
            if (width <= 0 || height <= 0) return;
            const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
            const drawWidth = image.naturalWidth * scale;
            const drawHeight = image.naturalHeight * scale;
            ctx.drawImage(
                image,
                margin + (width - drawWidth) / 2,
                top + (height - drawHeight) / 2,
                drawWidth,
                drawHeight,
            );
        };
    },
});

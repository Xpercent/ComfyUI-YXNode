import { app } from "../../../scripts/app.js";
import { ComfyWidgets } from "../../../scripts/widgets.js";

app.registerExtension({
    name: "YXNode.StringMarkdownNote",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "StringMarkdownNote") return;

        const originalCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = originalCreated?.apply(this, arguments);
            const yellow = globalThis.LGraphCanvas.node_colors.yellow;
            this.color = yellow.color;
            this.bgcolor = yellow.bgcolor;

            const text = this.widgets.find((widget) => widget.name === "string");
            text.hidden = true;
            text.options = {
                ...text.options,
                surfaces: { canvas: "never", vueNode: "never", panel: "never" },
            };

            const { widget: markdown } = ComfyWidgets.MARKDOWN(
                this,
                "markdown",
                ["STRING", { default: text.value || "" }],
                app,
            );
            markdown.serialize = false;
            markdown.options = { ...markdown.options, serialize: false };
            markdown.callback = (value) => { text.value = value; };
            this.__yxMarkdown = markdown;
            this.expandToFitContent?.();
            return result;
        };

        const originalExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            const result = originalExecuted?.apply(this, arguments);
            const text = message?.text?.[0];
            if (typeof text === "string") this.__yxMarkdown?.options.setValue?.(text);
            return result;
        };

        const originalConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const result = originalConfigure?.apply(this, arguments);
            const text = this.widgets.find((widget) => widget.name === "string");
            this.__yxMarkdown?.options.setValue?.(text?.value || "");
            return result;
        };
    },
});

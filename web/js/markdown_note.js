const { app } = window.comfyAPI.app;
const { api } = window.comfyAPI.api;
const { LGraphCanvas } = window;

const NODE_TYPE = "YXMarkdownNote";
const UPDATE_EVENT = "yxnode.markdown-note.updated";

function findNode(nodeId) {
    const numericId = Number(nodeId);
    return app.graph?.getNodeById?.(Number.isNaN(numericId) ? nodeId : numericId);
}

api.addEventListener(UPDATE_EVENT, ({ detail }) => {
    const node = findNode(detail?.node_id);
    if (!node || node.type !== NODE_TYPE || typeof detail?.text !== "string") return;

    const textWidget = node.widgets?.find((item) => item.name === "text");
    if (!textWidget || textWidget.value === detail.text) return;

    textWidget.value = detail.text;
    textWidget.callback?.(detail.text, app.canvas, node);
    node.graph?.change?.();
    node.setDirtyCanvas?.(true, true);
});

app.registerExtension({
    name: "YXNode.MarkdownNote",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_TYPE) return;

        const textInput = nodeData.input?.required?.text;
        if (textInput) textInput[0] = "MARKDOWN";

        nodeType.prototype.groupcolor = LGraphCanvas.node_colors.yellow.groupcolor;
        const originalOnNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            originalOnNodeCreated?.apply(this, arguments);
            this.color = LGraphCanvas.node_colors.yellow.color;
            this.bgcolor = LGraphCanvas.node_colors.yellow.bgcolor;
            this.serialize_widgets = true;
        };
    },
});

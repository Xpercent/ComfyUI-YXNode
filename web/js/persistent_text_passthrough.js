const { app } = window.comfyAPI.app;
const { api } = window.comfyAPI.api;

const NODE_TYPE = "PersistentTextPassthrough";
const UPDATE_EVENT = "yxnode.persistent-text.updated";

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
    name: "YXNode.PersistentTextPassthrough",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_TYPE) return;

        const originalOnNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            originalOnNodeCreated?.apply(this, arguments);
            this.serialize_widgets = true;
            this.setSize?.([
                Math.max(this.size[0], 300),
                Math.max(this.size[1], 210),
            ]);
        };
    },
});

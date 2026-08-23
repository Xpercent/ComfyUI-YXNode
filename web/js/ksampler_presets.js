import { yxNodeConsole } from "./yxnode_console.js";

const { app } = window.comfyAPI.app;

function addPresetButton(node, label, mode) {
    const button = node.addWidget("button", label, null, () => {
        yxNodeConsole.open(mode, node).catch((error) => window.alert(error.message));
    });
    button.options = { ...(button.options || {}), serialize: false };
}

app.registerExtension({
    name: "YXNode.KSamplerPresets",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "YXKSampler") return;
        const originalOnNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            originalOnNodeCreated?.apply(this, arguments);
            addPresetButton(this, "创建预设", "create");
            addPresetButton(this, "应用预设", "apply");
            this.setSize?.([Math.max(this.size[0], 290), this.computeSize?.()[1] || this.size[1]]);
        };
    },
});

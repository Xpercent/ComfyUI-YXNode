const { app } = window.comfyAPI.app;

function setupDynamicInputs(node) {
    const rebuild = () => {
        if (!node.inputs) node.inputs = [];

        const countWidget = node.widgets?.find(
            (widget) => widget.name === "inputcount",
        );
        if (!countWidget) return;

        const prefix = "string_";
        const target = countWidget.value;
        const current = node.inputs.filter((input) =>
            input.name?.startsWith(prefix),
        ).length;

        if (target === current) return;

        if (target < current) {
            for (let index = 0; index < current - target; index++) {
                node.removeInput(node.inputs.length - 1);
            }
        } else {
            for (let index = current + 1; index <= target; index++) {
                node.addInput(`${prefix}${index}`, "STRING", { shape: 7 });
            }
        }
    };

    node.addWidget("button", "Update inputs", null, rebuild);

    const countWidget = node.widgets?.find(
        (widget) => widget.name === "inputcount",
    );
    if (countWidget) {
        const originalCallback = countWidget.callback;
        countWidget.callback = function (value, canvas) {
            const result = originalCallback
                ? originalCallback.apply(this, arguments)
                : undefined;
            if (!canvas) rebuild();
            return result;
        };
    }
}

app.registerExtension({
    name: "YXNode.JoinStringMulti",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "JoinStringMulti") return;

        const originalOnNodeCreated =
            nodeType.prototype.onNodeCreated || function () {};
        nodeType.prototype.onNodeCreated = function () {
            originalOnNodeCreated.apply(this, arguments);
            setupDynamicInputs(this);
        };
    },
});

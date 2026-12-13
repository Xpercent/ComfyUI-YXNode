import { app } from "../../../scripts/app.js";

const MIN_INPUTS = 2;
const MAX_INPUTS = 20;

function syncInputs(node) {
    const countWidget = node.widgets?.find((widget) => widget.name === "string_count");
    if (!countWidget) return;

    const count = Math.min(
        MAX_INPUTS,
        Math.max(MIN_INPUTS, Math.trunc(Number(countWidget.value) || MIN_INPUTS)),
    );
    let changed = false;

    for (let index = node.inputs.length - 1; index >= 0; index--) {
        const match = /^string_(\d+)$/.exec(node.inputs[index].name || "");
        if (match && Number(match[1]) > count) {
            node.removeInput(index);
            changed = true;
        }
    }

    const existing = new Set(node.inputs.map((input) => input.name));
    for (let index = 1; index <= count; index++) {
        const name = `string_${index}`;
        if (!existing.has(name)) {
            node.addInput(name, "STRING");
            changed = true;
        }
    }

    if (!changed) return;

    const computed = node.computeSize();
    node.setSize([Math.max(node.size[0], computed[0]), computed[1]]);
    node.graph?.change?.();
    node.setDirtyCanvas?.(true, true);
}

app.registerExtension({
    name: "YXNode.JoinStringMultiple",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "JoinStringMultiple") return;

        const originalCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = originalCreated?.apply(this, arguments);
            const countWidget = this.widgets?.find((widget) => widget.name === "string_count");
            if (countWidget) {
                const originalCallback = countWidget.callback;
                const node = this;
                countWidget.callback = function () {
                    const result = originalCallback?.apply(this, arguments);
                    syncInputs(node);
                    return result;
                };
            }
            syncInputs(this);
            return result;
        };

        const originalConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const result = originalConfigure?.apply(this, arguments);
            syncInputs(this);
            return result;
        };
    },
});

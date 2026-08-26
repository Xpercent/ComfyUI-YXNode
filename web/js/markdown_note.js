const { app } = window.comfyAPI.app;
const { LiteGraph, LGraphCanvas, LGraphNode } = window;

const NODE_TYPE = "YXMarkdownNote";

app.registerExtension({
    name: "YXNode.MarkdownNote",
    registerCustomNodes() {
        if (LiteGraph.registered_node_types[NODE_TYPE]) return;

        // Ported from ComfyUI_frontend/src/extensions/core/noteNode.ts.
        class MarkdownNoteNode extends LGraphNode {
            static title = "Markdown Note";

            groupcolor = LGraphCanvas.node_colors.yellow.groupcolor;

            constructor(title) {
                super(title);

                this.color = LGraphCanvas.node_colors.yellow.color;
                this.bgcolor = LGraphCanvas.node_colors.yellow.bgcolor;

                if (!this.properties) {
                    this.properties = { text: "" };
                }
                app.widgets.MARKDOWN(
                    this,
                    "text",
                    ["STRING", { default: this.properties.text }],
                    app,
                );

                this.serialize_widgets = true;
                this.isVirtualNode = true;
            }
        }

        LiteGraph.registerNodeType(NODE_TYPE, MarkdownNoteNode);
        MarkdownNoteNode.category = "YXNode";
    },
});

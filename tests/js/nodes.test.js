import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, beforeEach, test } from "node:test";

// Recreate ComfyUI's URL layout without modifying its files or running a server.
const root = mkdtempSync(join(tmpdir(), "yxnode-"));
after(() => rmSync(root, { recursive: true, force: true }));
const web = join(root, "extensions/YXNode");
cpSync(new URL("../../web/", import.meta.url), web, { recursive: true });
writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module" }));
mkdirSync(join(root, "scripts"));
writeFileSync(join(root, "scripts/app.js"), "export const app = globalThis.testApp;");
writeFileSync(join(root, "scripts/api.js"), "export const api = globalThis.testApi;");
writeFileSync(join(root, "scripts/widgets.js"), "export const ComfyWidgets = globalThis.testWidgets;");
const extensions = new Map();
const imageLoads = [];
const app = globalThis.testApp = { registerExtension: ext => extensions.set(ext.name, ext) };
globalThis.testApi = { apiURL: path => `https://comfy.test${path}` };
globalThis.LGraphCanvas = { node_colors: { yellow: { color: "#432", bgcolor: "#653" } } };
globalThis.testWidgets = {
    MARKDOWN: (node, name, inputData) => {
        const widget = node.addDOMWidget(name, "MARKDOWN", {}, {
            getValue: () => widget.value,
            setValue: (value) => { widget.value = value; },
        });
        widget.value = inputData[1].default ?? "";
        return { widget };
    },
};
globalThis.Image = class {
    set src(url) {
        this.url = url;
        imageLoads.push(this);
    }
};
await import(pathToFileURL(join(web, "js/load_save_image.js")));
await import(pathToFileURL(join(web, "js/join_string_multiple.js")));
await import(pathToFileURL(join(web, "js/string_markdown_note.js")));
const preview = extensions.get("YXNode.LoadSaveImagePreview");
const joinStringExtension = extensions.get("YXNode.JoinStringMultiple");
const markdownNoteExtension = extensions.get("YXNode.StringMarkdownNote");
beforeEach(() => {
    app.nodeOutputs = {};
    imageLoads.length = 0;
});

test("join string count creates the input sockets and fits the node", () => {
    class JoinNode {
        widgets = [{ name: "string_count", value: 3, callback: () => "original" }];
        inputs = [];
        size = [200, 400];
        graph = { change: () => { this.changed = true; } };
        onNodeCreated() { return "created"; }
        onConfigure() { return "configured"; }
        addInput(name, type) { this.inputs.push({ name, type }); }
        removeInput(index) { this.inputs.splice(index, 1); }
        computeSize() { return [140, 40 + this.inputs.length * 20]; }
        setSize(size) { this.size = size; }
    }
    joinStringExtension.beforeRegisterNodeDef(JoinNode, {
        name: "JoinStringMultiple",
        input: { required: {} },
    });
    const node = new JoinNode();
    assert.equal(node.onNodeCreated(), "created");
    assert.deepEqual(node.inputs.map((input) => input.name), ["string_1", "string_2", "string_3"]);
    assert.deepEqual(node.size, [200, 100]);

    node.widgets[0].value = 1;
    assert.equal(node.widgets[0].callback(1), "original");
    assert.deepEqual(node.inputs.map((input) => input.name), ["string_1", "string_2"]);
    assert.deepEqual(node.size, [200, 80]);

    node.widgets[0].value = 4;
    assert.equal(node.onConfigure({}), "configured");
    assert.deepEqual(node.inputs.map((input) => input.name), ["string_1", "string_2", "string_3", "string_4"]);
    assert.deepEqual(node.size, [200, 120]);
    assert.equal(node.changed, true);
});

test("markdown note renders typed text, executed values and restored text", () => {
    class NoteNode {
        widgets = [{ name: "string", value: "# title", options: {} }];
        onNodeCreated() { return "created"; }
        onExecuted() { return "executed"; }
        onConfigure() { return "configured"; }
        addDOMWidget(name, type, element, options) {
            const widget = { name, type, options, value: "", serialize: true };
            this.widgets.push(widget);
            return widget;
        }
        expandToFitContent() { this.expanded = true; }
    }
    markdownNoteExtension.beforeRegisterNodeDef(NoteNode, {
        name: "StringMarkdownNote",
        input: { optional: {} },
    });
    const node = new NoteNode();
    assert.equal(node.onNodeCreated(), "created");

    const text = node.widgets.find((widget) => widget.name === "string");
    const markdown = node.widgets.find((widget) => widget.name === "markdown");
    assert.equal(node.color, "#432");
    assert.equal(node.bgcolor, "#653");
    assert.equal(text.hidden, true);
    assert.deepEqual(text.options.surfaces, { canvas: "never", vueNode: "never", panel: "never" });
    assert.equal(markdown.value, "# title");
    assert.equal(markdown.serialize, false);
    assert.equal(markdown.options.serialize, false);
    assert.equal(node.expanded, true);

    markdown.callback("**edited**");
    assert.equal(text.value, "**edited**");

    assert.equal(node.onExecuted({ text: ["from upstream"] }), "executed");
    assert.equal(markdown.value, "from upstream");
    assert.equal(text.value, "**edited**");

    text.value = "restored";
    assert.equal(node.onConfigure({}), "configured");
    assert.equal(markdown.value, "restored");
});

function imageNode() {
    class ImageNode {
        widgets = [{ name: "load_image", value: "file.png" }, { name: "upload" }];
        id = 42;
        graph = { isRootGraph: true, setDirtyCanvas: () => { this.dirty = true; } };
        onNodeCreated() { return "created"; }
        onExecuted(message) { return message.images[0].filename; }
        onConfigure(filename) { this.__yxSavedPreviewWidget.value = JSON.stringify({ filename }); }
        addWidget(type, name, value) {
            const widget = { type, name, value };
            this.widgets.push(widget);
            return widget;
        }
    }
    const input = { optional: {} };
    preview.beforeRegisterNodeDef(ImageNode, { name: "LoadSaveImage", input });
    assert.equal(input.optional.upload[1].imageInputName, "load_image");
    const node = new ImageNode();
    assert.equal(node.onNodeCreated(), "created");
    return node;
}

test("a connected image suppresses stale upload validation", () => {
    const [file] = imageNode().widgets;
    const inputs = [{ name: "image" }];
    assert.equal(file.serializeValue({ inputs, resolveInput: () => ({}) }), undefined);
    assert.equal(file.serializeValue({ inputs, resolveInput: () => null }), "file.png");
});

test("restore previews locally for nodes that share an id", () => {
    const original = imageNode();
    original.onConfigure("original.png");
    const copy = imageNode();
    copy.graph = original.graph;
    copy.onConfigure("copy.png");

    const [originalImage, copyImage] = imageLoads;
    originalImage.onload();
    copyImage.onload();

    assert.deepEqual(original.imgs, [originalImage]);
    assert.deepEqual(copy.imgs, [copyImage]);
    assert.equal(originalImage.url.includes("filename=original.png"), true);
    assert.equal(copyImage.url.includes("filename=copy.png"), true);
    assert.deepEqual(app.nodeOutputs, {});
});

test("reconfiguration replaces an in-flight preview", () => {
    const node = imageNode();
    node.onConfigure("old.png");
    const stalePreview = imageLoads.at(-1);
    node.onConfigure("new.png");
    const newPreview = imageLoads.at(-1);

    stalePreview.onload();
    newPreview.onload();

    assert.equal(JSON.parse(node.__yxSavedPreviewWidget.value).filename, "new.png");
    assert.deepEqual(node.imgs, [newPreview]);
});

test("uploads and new results invalidate stale preview loads", () => {
    const node = imageNode();
    node.onConfigure("old.png");
    const uploadedPreview = imageLoads.at(-1);
    node.widgets[0].callback();
    uploadedPreview.onload();
    assert.equal(node.__yxSavedPreviewWidget.value, "");
    assert.equal(node.imgs, undefined);

    node.onConfigure("old.png");
    const stalePreview = imageLoads.at(-1);
    assert.equal(node.onExecuted({ images: [{ filename: "fresh.png", type: "output" }] }), "fresh.png");
    const freshPreview = imageLoads.at(-1);
    stalePreview.onload();
    freshPreview.onload();

    assert.equal(JSON.parse(node.__yxSavedPreviewWidget.value).filename, "fresh.png");
    assert.deepEqual(node.imgs, [freshPreview]);
    assert.deepEqual(app.nodeOutputs, {});
});

test("sidebar loads from the host extension URL and opens its installed stylesheet", async () => {
    await import(pathToFileURL(join(web, "js/sidebar.js")));
    let tab, link;
    app.extensionManager = { sidebarTab: { registerSidebarTab: value => { tab = value; } } };
    globalThis.document = { createElement: () => ({}), head: { append: value => { link = value; } } };
    extensions.get("YXNode.Sidebar").setup();
    assert.equal(tab.title, "YXNode");
    assert.equal(link.href, pathToFileURL(join(web, "css/sidebar.css")).href);
});

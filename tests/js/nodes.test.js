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
writeFileSync(join(root, "scripts/api.js"), "export const api = {};");
const extensions = new Map();
const app = globalThis.testApp = { registerExtension: ext => extensions.set(ext.name, ext) };
await import(pathToFileURL(join(web, "js/load_save_image.js")));
const preview = extensions.get("YXNode.LoadSaveImagePreview");
const frames = [];
globalThis.requestAnimationFrame = callback => frames.push(callback);
beforeEach(() => {
    app.nodeOutputs = {};
    frames.length = 0;
});

function imageNode() {
    class ImageNode {
        widgets = [{ name: "load_image", value: "file.png" }, { name: "upload" }];
        id = 42;
        isLoading = false;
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

test("restore only the last configured preview under the correct graph key", () => {
    for (const key of ["42", "inner:42"]) {
        const node = imageNode();
        if (key.includes(":")) Object.assign(node.graph, { id: "inner", isRootGraph: false });
        node.onConfigure("old.png");
        node.onConfigure("new.png");
        frames.shift()();
        assert.equal(node.isLoading, true);
        frames.shift()();
        assert.equal(node.isLoading, false);
        assert.equal(node.dirty, true);
        assert.deepEqual(app.nodeOutputs[key], { images: [{ filename: "new.png" }] });
    }
});

test("an upload or a new result cancels a pending preview", () => {
    const node = imageNode();
    node.onConfigure("old.png");
    node.widgets[0].callback();
    frames.shift()();
    assert.equal(node.__yxSavedPreviewWidget.value, "");
    node.onConfigure("old.png");
    assert.equal(node.onExecuted({ images: [{ filename: "fresh.png" }] }), "fresh.png");
    frames.shift()();
    assert.equal(JSON.parse(node.__yxSavedPreviewWidget.value).filename, "fresh.png");
    assert.deepEqual(app.nodeOutputs, {});
    assert.equal(node.isLoading, false);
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

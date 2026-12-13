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
const extensions = new Map();
const imageLoads = [];
const app = globalThis.testApp = { registerExtension: ext => extensions.set(ext.name, ext) };
globalThis.testApi = { apiURL: path => `https://comfy.test${path}` };
globalThis.Image = class {
    set src(url) {
        this.url = url;
        imageLoads.push(this);
    }
};
await import(pathToFileURL(join(web, "js/load_save_image.js")));
const preview = extensions.get("YXNode.LoadSaveImagePreview");
beforeEach(() => {
    app.nodeOutputs = {};
    imageLoads.length = 0;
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

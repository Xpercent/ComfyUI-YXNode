import assert from "node:assert/strict";
import { test } from "node:test";
import { missingModels } from "../../web/js/models/scan.js";
import { createDownloads } from "../../web/js/models/download.js";

const path = "art/ink.safetensors";
const candidate = { name: "art\\ink.safetensors", isMissing: true, nodeType: "Unknown", widgetName: "file" };
const response = data => ({ ok: true, json: async () => data });

test("Issues candidates without URLs survive; node names and arbitrary strings do not decide missingness", async () => {
    const confirmedCandidates = [
        { ...candidate, directory: "vae" }, { ...candidate, widgetName: "clip_name2" },
        { ...candidate, widgetName: "clip_name", directory: "clip_vision" },
        { ...candidate, nodeType: "LoRA Loader", widgetName: "model_name" },
        { ...candidate, name: "installed.pth", isMissing: false }, { ...candidate, isMissing: undefined },
    ];
    const result = await missingModels({
        rootGraph: { nodes: [{ type: "CheckpointLoader", widgets: [{ value: "not-a-model.safetensors" }] }] },
        refreshMissingModels: async () => ({ missingModels: [], confirmedCandidates }),
    });
    assert.deepEqual(result.map(item => [item.category, item.path]), [
        ["vae", path], ["text_encoders", path], ["clip_vision", path], [null, path],
    ]);
});

test("switching workflow during the host scan discards the old graph", async () => {
    const old = Promise.withResolvers();
    let state;
    const downloads = createDownloads({ app: { refreshMissingModels: () => old.promise },
        fetchApi: () => assert.fail("stale scan"), render: value => { state = value; } });
    const scan = downloads.scan();
    downloads.reset();
    old.resolve({ confirmedCandidates: [candidate] });
    await scan;
    assert.deepEqual(state.items, []);
    assert.equal(state.scanning, false);
    assert.doesNotMatch(state.message, /失败/);
});

test("manual category rechecks local files before lookup", async () => {
    const app = { refreshMissingModels: async () => ({ confirmedCandidates: [candidate] }) };
    const calls = [];
    let state;
    const downloads = createDownloads({ app, render: value => { state = value; }, fetchApi: async (route, options) => {
        const { items } = JSON.parse(options.body);
        calls.push([route, items[0].category]);
        return response({ directories: { vae: ["/vae"] }, items: items[0].category ? [] : [{ path, state: "unclassified" }] });
    } });
    await downloads.scan();
    await downloads.classify(state.items[0], "vae");
    assert.deepEqual(state.items, []);
    assert.deepEqual(calls, [["/yxnode/models/scan", null], ["/yxnode/models/scan", "vae"]]);
});

test("batch tracks identical filenames separately and refreshes Issues after completion", async t => {
    const confirmedCandidates = ["vae", "loras"].map(directory => ({ ...candidate, directory }));
    const app = { refreshMissingModels: t.mock.fn(async () => ({ confirmedCandidates })) };
    let state, poll;
    t.mock.method(globalThis, "setTimeout", callback => { poll = callback; });
    const downloads = createDownloads({ app, render: value => { state = value; }, fetchApi: async (route, options) => {
        const { items, category } = JSON.parse(options.body);
        switch (route.split("/").at(-1)) {
            case "scan": return response({ directories: { vae: ["/v"], loras: ["/l"] },
                items: items.map(item => ({ ...item, state: "pending" })) });
            case "lookup": return response({ state: "ready", url: `https://hf-mirror.net/repo/${category}` });
            case "download":
                assert.deepEqual(items.map(item => [item.category, item.root]), [["vae", "/v"], ["loras", "/l"]]);
                return response({ items: [{ state: "waiting", gid: "a" }, { state: "waiting", gid: "b" }] });
            case "status": return response({ items: [{ state: "complete" }, { state: "error", error: "failed" }] });
        }
    } });
    await downloads.scan();
    await downloads.download();
    await poll();
    assert.deepEqual(state.items.map(item => [item.category, item.state]), [["vae", "complete"], ["loras", "error"]]);
    assert.equal(app.refreshMissingModels.mock.callCount(), 2);
});

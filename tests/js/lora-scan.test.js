import assert from "node:assert/strict";
import { test } from "node:test";
import { workflowLoras } from "../../web/js/lora/scan.js";
import { addLoader, collectLoras } from "../../web/js/lora/loaders.js";

const MANAGER = "Lora Loader (LoraManager)";
const POWER = "Power Lora Loader (rgthree)";

test("download scan keeps relative paths, finds nested stacks and uses live widgets instead of stale files", () => {
    const root = {
        nodes: [
            { type: "CheckpointLoader", widgets: [
                { name: "checkpoint", value: "wrong.ckpt" },
                { name: "LoRA_stack", value: [["A\\ink.SAFETENSORS", 0.5], { other: ["x.pt", "note.txt"] }] },
            ] },
            { comfyClass: "LoConLoader", widgets: [{ name: "file", value: "B/ink.SAFETENSORS" }],
                last_serialization: { widgets_values: ["old.pt"] } },
            { type: "Missing", last_serialization: { type: POWER, widgets_values: [
                { lora: "A/ink.SAFETENSORS" }, { on: false, lora: "disabled.sft" }, null,
            ] } },
            { type: "Other", widgets_values: ["wrong.pt"] },
            { type: "LoraLoader", widgets_values: ["local.bin"] },
        ],
        subgraphs: new Map(),
    };
    const child = { nodes: [
        { type: "LoraLoader", mode: 4, widgets_values_named: { lora_name: "unused.ckpt" } },
        { type: "LoRA Stack", widgets_values: ["second.pth", "unknown.pt.bak", "quant.gguf"] },
    ] };
    root.subgraphs.set("unused", child);
    assert.deepEqual(workflowLoras(root), [
        "A/ink.SAFETENSORS", "x.pt", "B/ink.SAFETENSORS", "disabled.sft", "local.bin", "unused.ckpt", "second.pth", "quant.gguf",
    ]);
});

test("live Manager, Power and official widgets take precedence; zero clip and independent Manager metadata survive", () => {
    const source = { name: "art\\ink", active: true, strength: "0.5", lbw: { blocks: [1] }, curve: [[0, 1]] };
    const root = { nodes: [
        { type: MANAGER, widgets: [{ name: "loras", value: [
            source, { name: "hidden", active: false, strength: 1 }, { active: true, name: "zero", strength: 0 },
            { name: "invalid", active: true, strength: "n/a" }, { name: "bad clip", active: true, strength: 1, clipStrength: Infinity },
        ] }], last_serialization: { widgets_values_named: { loras: [{ active: true, name: "old", strength: 1 }] } } },
        { type: POWER, widgets: [
            { name: "lora_1", value: { on: true, lora: "fine.SFT", strength: -1, strengthTwo: 0 } },
            { name: "lora_2", value: { on: false, lora: "off.pt", strength: 1 } },
            { name: "lora_3", value: { on: true, lora: "None", strength: 1 } },
        ], last_serialization: { widgets_values: [{ on: true, lora: "old.pt", strength: 1 }] } },
        { type: "LoraLoader", inputs: [{ name: "model", link: 8 }, { name: "strength_clip", link: null }],
            widgets: [{ name: "lora_name", value: "clip.pt" }, { name: "strength_model", value: 0 }],
            last_serialization: { widgets_values_named: { strength_clip: 0.8 }, widgets_values: ["old.pt", 1, 1] } },
        { type: "LoraLoaderModelOnly", widgets_values: ["model.ckpt", 0.75, 1] },
        { type: "LoraLoader", widgets_values: ["None", 1, 1] },
    ] };
    const { entries, linked } = collectLoras(root);
    assert.equal(linked, 0);
    assert.deepEqual([...entries.values()], [
        { ...source, name: "art/ink", strength: 0.5, clipStrength: 0.5, expanded: false },
        { name: "fine", strength: -1, clipStrength: 0, active: true, expanded: true },
        { name: "clip", strength: 0, clipStrength: 0.8, active: true, expanded: true },
        { name: "model", strength: 0.75, clipStrength: 0, active: true, expanded: true },
    ]);
    entries.get("art/ink").curve[0][1] = 0;
    entries.get("art/ink").lbw.blocks[0] = 0;
    assert.deepEqual(source.curve, [[0, 1]]);
    assert.deepEqual(source.lbw.blocks, [1]);
});

test("enabled subgraphs are traversed once in node order; conflicting normalized weights keep the first pair", () => {
    const branch = { nodes: [
        { last_serialization: { type: MANAGER, widgets_values: ["tags", [{ active: true, name: "folder/ink", strength: 0.6 }]] } },
        { type: "inner" },
        { type: "LoraLoader", widgets_values: ["folder/ink.pt", 0.6, 0.9] },
    ] };
    const inner = { nodes: [
        { type: "branch" },
        { last_serialization: { type: POWER, widgets_values_named: {
            lora_1: { on: true, lora: "other.bin", strength: 0.25 },
            lora_2: { on: true, lora: "folder\\ink.gguf", strength: 0.6 },
        } } },
        { type: MANAGER, inputs: [{ name: "loras", link: 0 }], widgets_values: [[{ active: true, name: "dynamic", strength: 1 }]] },
    ] };
    const unused = { nodes: [{ type: "LoraLoader", widgets_values: ["hidden.pt", 1, 1] }] };
    const root = {
        nodes: [
            { type: "unused", mode: 4 }, { type: "branch", mode: 2 }, { type: "branch" }, { type: "branch" },
            { last_serialization: { type: "LoraLoader", mode: 2, widgets_values: ["muted.pt", 1, 1] } },
            { type: "LoraLoader", widgets_values: ["folder\\ink.safetensors", 1, 0.6] },
            { type: "LoraLoader", widgets_values: ["other.pt", 0.25, 0.25] },
        ],
        subgraphs: new Map([["branch", branch], ["inner", inner], ["unused", unused]]),
    };
    const { entries, conflicts, linked } = collectLoras(root);
    assert.deepEqual([...entries.keys()], ["folder/ink", "other"]);
    assert.equal(entries.get("folder/ink").strength, 0.6);
    assert.equal(entries.get("folder/ink").clipStrength, 0.6);
    assert.deepEqual([...conflicts], ["folder/ink"]);
    assert.equal(linked, 1);
});

test("linked LoRA parameters skip a whole loader, not its model or clip connections", () => {
    const nodes = ["lora_name", "strength_model", "strength_clip"].map((name) => ({
        last_serialization: { type: "LoraLoader", inputs: [{ name, link: 0 }], widgets_values: ["stale.pt", 1, 1] },
    }));
    nodes.push(
        { type: POWER, inputs: [{ name: "lora_1", link: 1 }], widgets_values: [{ on: true, lora: "stale.pt", strength: 1 }] },
        { type: MANAGER, inputs: [{ name: "clip", link: 1 }], widgets_values_named: { loras: [{ active: true, name: "static", strength: 1 }] } },
    );
    const { entries, linked } = collectLoras({ nodes });
    assert.deepEqual([...entries.keys()], ["static"]);
    assert.equal(linked, 4);
});

test("new Manager node gets reloadable tags and rows right of the workflow in one undo step", () => {
    const events = [];
    const root = {
        nodes: [{ pos: [10, -20], size: [100, 40] }, { pos: [-30, 100], size: [230, 50] }],
        beforeChange() { events.push("before"); },
        add(node) { events.push(node); },
        afterChange() { events.push("after"); },
    };
    const rows = [{ name: "tiny", strength: 1e-7, clipStrength: -1.2 }, { name: "folder/large", strength: 1000, clipStrength: 0 }];
    assert.throws(() => addLoader(root, rows, () => ({ widgets: [{ name: "loras" }] })), /安装或更新 LoRA Manager/);
    const node = addLoader(root, rows, (type) => ({ type, widgets: [{ name: "loras" }, { name: "text" }] }));
    assert.deepEqual(events, ["before", node, "after"]);
    assert.equal(node.type, MANAGER);
    assert.deepEqual(node.pos, [248, -20]);
    assert.deepEqual(node.widgets[0].value, rows);
    assert.equal(node.widgets[1].value, "<lora:tiny:0.0000001:-1.2> <lora:folder/large:1000:0>");
});

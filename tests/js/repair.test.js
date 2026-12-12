import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { clearOrphans, incidentLinks, scan } from "../../web/js/repair/scan.js";
import { interfaceScore, nodeChoices, slotMap } from "../../web/js/repair/match.js";
import { applyChoice, repairCopy, replacement } from "../../web/js/repair/replace.js";

const fixture = readFileSync(new URL("../fixtures/repair.json", import.meta.url), "utf8");
const compatible = (a, b) => a === b || a === "*" || b === "*";
const image = { name: "image", type: "IMAGE" };
const candidate = {
    shape: { inputs: [{ name: "text", type: "STRING" }, image], outputs: [image] },
    widgets: [{ name: "style", type: "combo", options: { values: ["new"] }, value: "new" },
              { name: "weight", type: "number", value: 0 }],
};
const target = { id: 2, type: "ImageFilter" };
const choice = { value: "ImageFilterV2", dropped: new Set(["11"]), resetsWidgets: true };

test("scan finds serialized missing types in both scopes without flagging resources or subgraphs", () => {
    const child = { nodes: [{ type: "Missing", inputs: [{ link: 10 }] }], links: new Map() };
    const root = {
        nodes: [{ type: "Known" }, { type: "inner" }, { type: "asset:foo" },
            { type: "placeholder", last_serialization: { type: "Lost", outputs: [{ links: ["10"] }] } }],
        links: new Map([[10, {}]]), subgraphs: new Map([["inner", child]]),
    };
    const { issues, orphans } = scan(root, { Known: {} });
    assert.deepEqual(issues.map(issue => issue.type), ["Lost", "Missing"]);
    assert.equal(orphans, 1);
});

test("clear only orphan references within their own scope, not original nested metadata", () => {
    const source = JSON.parse(fixture);
    const { count, workflow } = repairCopy(source, clearOrphans);
    assert.equal(count, 2);
    assert.deepEqual(workflow.nodes[0].outputs[0].links, [10]);
    assert.equal(workflow.definitions.subgraphs[0].nodes[0].inputs[0].link, null);
    assert.equal(repairCopy(workflow, clearOrphans).count, 0);
    assert.deepEqual(source, JSON.parse(fixture));
});

test("rewire both link formats, floating endpoints, opposite slots and reroutes on the copy", () => {
    const source = JSON.parse(fixture);
    const { workflow, count } = repairCopy(source, scopes => applyChoice(scopes, target, choice, candidate, compatible));
    assert.equal(count, 1);
    const node = workflow.nodes[1];
    assert.equal(node.type, choice.value);
    assert.equal(node.inputs[1].link, 10);
    assert.deepEqual(node.outputs[0].links, [12]);
    assert.equal(workflow.links[0][4], 1);
    assert.equal(workflow.links[1].origin_slot, 0);
    assert.equal(workflow.floatingLinks[0].origin_slot, 0);
    assert.deepEqual(workflow.nodes[2].inputs, [{ link: null }, { link: 12 }]);
    assert.deepEqual(workflow.extra, { linkExtensions: [{ id: 12 }], linkPresentation: { 12: {} } });
    assert.deepEqual(workflow.reroutes[0].linkIds, [12]);
    assert.deepEqual(node.widgets_values, ["new", 0.75]);
    assert.equal(workflow.definitions.subgraphs[0].nodes[0].type, target.type);
    assert.deepEqual(source, JSON.parse(fixture));
});

test("target a child with a repeated node id and reject stale replacement previews", () => {
    const source = JSON.parse(fixture);
    const replace = (id, preview) => repairCopy(source, scopes => applyChoice(scopes, id, preview, candidate, compatible));
    const { workflow } = replace({ ...target, graphId: "inner" }, choice);
    assert.equal(workflow.nodes[1].type, target.type);
    assert.equal(workflow.definitions.subgraphs[0].nodes[0].type, choice.value);
    assert.equal(replace({ ...target, type: "other" }, choice).count, 0);
    assert.throws(() => replace(target, { ...choice, dropped: new Set() }), /请复查/);
    assert.throws(() => replace(target, { ...choice, resetsWidgets: false }), /请复查/);
});

test("avoid guessing between two equivalent ports; count maximum compatible interface pairs", () => {
    const to = [{ name: "a", type: "IMAGE" }, { name: "b", type: "IMAGE" }];
    assert.equal(slotMap([image], to, [{ target: 0, type: "IMAGE" }], "target", compatible).size, 0);
    const score = interfaceScore({ inputs: [{ type: "*" }, image] },
        { inputs: [image, { type: "MASK" }] }, compatible);
    assert.equal(score, 1);
});

test("prefer fewer lost connections; interface prefilter excludes missing metadata", () => {
    const { nodes, links, floatingLinks } = JSON.parse(fixture);
    const old = nodes[1];
    const incident = incidentLinks(old.id, links, floatingLinks);
    const options = {
        entries: [["ImageFilterV2", {}], ["ImageAdjust", { nodeData: { output: ["MASK", "IMAGE"] } }]],
        isValidConnection: compatible,
        preview: type => replacement(old, type, incident,
            type === "ImageFilterV2" ? candidate : { shape: old }, compatible),
    };
    const choices = mode => nodeChoices(old, old.type, { ...options, mode }).map(item => item.value);
    assert.deepEqual(choices("name"), ["ImageAdjust", "ImageFilterV2"]);
    assert.deepEqual(choices("interface"), ["ImageAdjust"]);
});

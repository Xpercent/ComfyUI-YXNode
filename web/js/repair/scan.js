const RESOURCE_ID = /^(?:[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$|(?:resource|asset|file|media):)/i;

function orphanedSlots(node, exists, clear = false) {
    let count = 0;
    const inputs = node.inputs ?? [];
    for (const [index, input] of inputs.entries()) {
        if (input.link == null || exists(input.link)) continue;
        count++;
        if (clear) {
            if (node.inputs === inputs) node.inputs = inputs.slice();
            node.inputs[index] = { ...input, link: null };
        }
    }
    const outputs = node.outputs ?? [];
    for (const [index, output] of outputs.entries()) {
        if (!output.links) continue;
        const missing = output.links.reduce((total, id) => total + Number(!exists(id)), 0);
        count += missing;
        if (clear && missing) {
            if (node.outputs === outputs) node.outputs = outputs.slice();
            node.outputs[index] = { ...output, links: output.links.filter(exists) };
        }
    }
    return count;
}

// Live graphs use maps. Keep the graph and node identities for the stale-selection check.
export function scan(root, registry) {
    const issues = [];
    let orphans = 0;
    for (const graph of [root, ...root.subgraphs.values()]) {
        const ids = new Set();
        for (const id of graph.links.keys()) ids.add(String(id));
        const exists = (id) => ids.has(String(id));
        for (const node of graph.nodes) {
            orphans += orphanedSlots(node.last_serialization ?? node, exists);
            const type = node.last_serialization?.type ?? node.type;
            if (root.subgraphs.has(type) || graph.subgraphs?.has(type) || RESOURCE_ID.test(type)) continue;
            if (!Object.hasOwn(registry, type)) issues.push({ graph, node, kind: "节点", type });
        }
    }
    return { issues, orphans };
}

// Workflows can contain both legacy tuple links and object links.
export function incidentLinks(id, links, floatingLinks) {
    const result = [];
    const nodeId = String(id);
    for (const [items, floating] of [[links, false], [floatingLinks, true]]) {
        for (const link of items ?? []) {
            const tuple = Array.isArray(link);
            const origin = String(tuple ? link[1] : link.origin_id) === nodeId ? Number(tuple ? link[2] : link.origin_slot) : null;
            const target = String(tuple ? link[3] : link.target_id) === nodeId ? Number(tuple ? link[4] : link.target_slot) : null;
            if (origin !== null || target !== null) {
                result.push({ id: tuple ? link[0] : link.id, origin, target, type: tuple ? link[5] : link.type, floating });
            }
        }
    }
    return result;
}

// Called only on the serialized scopes prepared by repairCopy.
export function clearOrphans(scopes) {
    let count = 0;
    for (const scope of scopes) {
        const ids = new Set((scope.links ?? []).map((link) => String(Array.isArray(link) ? link[0] : link.id)));
        const exists = (id) => ids.has(String(id));
        for (const node of scope.nodes) count += orphanedSlots(node, exists, true);
    }
    return count;
}

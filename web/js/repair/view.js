import { app } from "../../../../scripts/app.js";
import { button, element } from "../dom.js";
import { clearOrphans, incidentLinks, scan } from "./scan.js";
import { nodeChoices } from "./match.js";
import { applyChoice, repairCopy, replacement } from "./replace.js";

const TITLE = "缺失节点替换";
let notice;
let candidateMode = "name";

function isValidConnection(from, to) {
    return LiteGraph.isValidConnection(from, to);
}

function createCandidate(type) {
    const node = LiteGraph.createNode(type);
    return node && { shape: node.serialize(), widgets: node.widgets };
}

function choicesFor({ graph, node, type }, entries, candidates) {
    const previous = node.serialize();
    const links = incidentLinks(node.id, graph.links.values(), graph.floatingLinks?.values());
    return nodeChoices(previous, type, {
        mode: candidateMode, entries, isValidConnection,
        preview(next) {
            try {
                if (!candidates.has(next)) candidates.set(next, createCandidate(next));
                const candidate = candidates.get(next);
                return candidate && replacement(previous, next, links, candidate, isValidConnection);
            } catch (error) {
                console.warn(`[${TITLE}] 无法检查候选节点 ${next}`, error);
            }
        },
    });
}

async function openCopy(root, repair) {
    if (root !== app.rootGraph) return;
    const toast = app.extensionManager.toast;
    try {
        const { workflow, count } = repairCopy(root.serialize(), repair);
        if (!count) {
            toast.info("没有可应用的修复，请复查。");
            return;
        }
        workflow.id = LiteGraph.uuidv4();
        const name = app.extensionManager.workflow.activeWorkflow?.filename ?? "工作流";
        const result = await app.loadGraphData(workflow, true, true, `${name} - YXNode 修复`);
        if (result) toast.success(`已在修复副本中处理 ${count} 项`);
        else toast.warning("未能确认修复副本已打开。");
    } catch (error) {
        toast.error("无法打开修复副本", { description: error.message });
    }
}

function candidateList(root, { graph, node, type }, choices) {
    const list = element("ol", "", "yxnode-repair-candidates");
    for (const [index, choice] of choices.entries()) {
        const row = element("li", "", "yxnode-repair-candidate");
        const info = element("div");
        const details = [
            `名称相似度 ${Math.round(Math.min(1, choice.score) * 100)}%`,
            choice.dropped.size ? `应用后会断开 ${choice.dropped.size} 条无法匹配的连线，请在副本中检查。` : "",
            choice.resetsWidgets ? "部分控件值将重置" : "",
            `接口匹配 ${Math.round(choice.interfaces * 100)}%`,
        ];
        info.append(element("div", `${index + 1}. ${choice.label}`), element("small", details.filter(Boolean).join(" · ")));
        const replace = button("替换", () => openCopy(root, (scopes) => {
            if (graph.getNodeById(node.id) !== node) return 0;
            const target = { graphId: graph === root ? null : graph.id, id: node.id, type };
            return applyChoice(scopes, target, choice, createCandidate(choice.value), isValidConnection);
        }));
        replace.setAttribute("aria-label", `替换为 ${choice.label}`);
        row.append(info, replace);
        list.append(row);
    }
    return list;
}

function candidateModeNav(panel) {
    const nav = element("nav", "", "yxnode-repair-modes");
    nav.setAttribute("aria-label", "候选节点初筛方式");
    for (const [mode, label] of [["name", "按名称初筛"], ["interface", "按接口初筛"]]) {
        const tab = button(label, () => {
            if (candidateMode === mode) return;
            candidateMode = mode;
            renderRepair(panel);
        });
        tab.setAttribute("aria-pressed", String(candidateMode === mode));
        nav.append(tab);
    }
    return nav;
}

export function renderRepair(panel, findings) {
    const root = app.rootGraph;
    const registry = LiteGraph.registered_node_types;
    const { issues, orphans } = findings ?? scan(root, registry);
    const toolbar = element("div", "", "yxnode-sidebar-toolbar");
    toolbar.append(button("复查", () => renderRepair(panel)));
    if (orphans) {
        toolbar.append(button(`清理 ${orphans} 个悬空引用并打开副本`, () => openCopy(root, clearOrphans)));
    }
    const status = element("p", issues.length || orphans
        ? `缺失节点 ${issues.length} 项；悬空端口引用 ${orphans} 个。`
        : "未发现缺失节点或悬空端口引用。", "yxnode-sidebar-status");
    status.setAttribute("role", "status");
    const list = element("div", "", "yxnode-sidebar-list");
    if (issues.length) list.append(candidateModeNav(panel));
    const candidates = new Map();
    const entries = issues.length ? Object.entries(registry) : [];
    for (const issue of issues) {
        const { graph, node, type } = issue;
        const row = element("article", "", "yxnode-repair-issue");
        const location = graph === root ? `#${node.id}` : `${graph.name} / #${node.id}`;
        row.append(element("p", `${location} ${node.title || node.type} · 缺失节点：${type}`));
        const choices = choicesFor(issue, entries, candidates);
        if (!choices.length) {
            const message = candidateMode === "interface"
                ? "没有可用的接口相似候选，或原/候选节点接口信息不足；可切换到名称初筛。"
                : "没有找到名称相近的本地节点。请安装原节点包或手动替换。";
            row.append(element("small", message));
        } else {
            row.append(candidateList(root, issue, choices));
        }
        list.append(row);
    }
    panel.replaceChildren(toolbar, status, list);
}

export function refreshRepair(openRepair, panel) {
    const toast = app.extensionManager.toast;
    if (notice != null) toast.dismiss(notice);
    notice = undefined;
    const findings = scan(app.rootGraph, LiteGraph.registered_node_types);
    if (panel) renderRepair(panel, findings);
    const { issues, orphans } = findings;
    if (issues.length || orphans) {
        notice = toast.warning(TITLE, {
            description: `发现 ${issues.length} 项缺失和 ${orphans} 个悬空端口引用。`,
            action: { label: "查看修复建议", onClick: openRepair },
        });
    }
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createDownloads, downloadable, taskLabel } from "../../web/js/lora/download.js";

const defaults = { directories: ["A", "B"], directory: "A" };
const graph = (...paths) => ({ nodes: [{ type: "LoRA Stack", widgets_values: paths }] });
const ready = ({ name }) => ({ path: name, url: `https://hf-mirror.net/${name}`, state: "ready" });
const waiting = (body) => ({ ...ready(body), task: { state: "waiting", gid: "g1" } });

function setup(t, handlers, refresh) {
    const routes = {
        settings: () => defaults,
        scan: ({ names }) => ({ items: names.map((path) => ({ path, name: path.split("/").at(-1), state: "pending" })) }),
        lookup: ready,
        ...handlers,
    };
    const changes = [];
    const downloads = createDownloads({
        async fetchApi(url, options) {
            const action = url.replace(/^\/yxnode\/loras\//, "");
            const result = await routes[action](options && JSON.parse(options.body), options?.signal);
            return result instanceof Response ? result : Response.json(result);
        },
        refresh,
        onChange({ message }) { changes.push(message); },
    });
    t.after(() => downloads.unmount());
    return { ...downloads, changes };
}

test("lookup concurrency is bounded, results stay in workflow order and a failed lookup does not stop others", async (t) => {
    const gate = Promise.withResolvers();
    const d = setup(t, {
        async lookup(body) {
            await gate.promise;
            if (body.name === "a.pt") return Response.json({ error: "归档站超时" }, { status: 502 });
            if (body.name === "c.pt") return { state: "no_huggingface" };
            if (body.name === "d.pt") return { state: "not_found" };
            return ready(body);
        },
    });
    await d.mount();
    const scan = d.scan(graph("a.pt", "dir\\b.pt", "c.pt", "d.pt"));
    await setImmediate();
    assert.equal(d.state.scanning, true);
    assert.deepEqual(d.state.items.map((i) => i.state), ["querying", "querying", "querying", "pending"]);
    gate.resolve();
    await scan;
    assert.equal(d.state.scanning, false);
    assert.deepEqual(d.state.items.map((i) => i.state), ["lookup_error", "ready", "no_huggingface", "not_found"]);
    assert.equal(d.state.items[0].error, "归档站超时");
    assert.deepEqual(d.state.items.filter(downloadable).map((i) => i.path), ["dir/b.pt"]);
    assert.ok(d.changes.includes("缺失 4 个 · 已查询 3/4"));
    assert.equal(d.state.message, "缺失 4 个 · 有 HF 镜像 1 个 · 无可用链接 3 个");
    await d.scan(graph());
    assert.equal(d.state.message, "当前工作流没有缺失的 LoRA");
    assert.deepEqual(d.state.items, []);
});

test("failed settings support retry; saving blocks downloads and failure keeps the previous directory", async (t) => {
    const save = Promise.withResolvers();
    let reads = 0;
    const submissions = [];
    const d = setup(t, {
        settings(body) {
            if (body) return save.promise;
            if (!reads++) throw new Error("读取失败");
            return defaults;
        },
        download(body) {
            submissions.push(body);
            return { items: [{ path: "a.pt", state: "waiting", gid: "g" }] };
        },
    });
    await d.mount();
    await d.scan(graph("a.pt"));
    assert.equal(d.state.directory.error, "读取失败");
    assert.equal(d.state.canDownload, false);
    await d.updateDirectory();
    assert.equal(d.state.canDownload, true);
    const saving = d.updateDirectory("B");
    assert.equal(d.state.canDownload, false);
    await d.download();
    save.reject(new Error("无法保存"));
    await saving;
    assert.equal(d.state.directory.error, "无法保存");
    await d.download();
    assert.deepEqual(submissions, [{ names: ["a.pt"], directory: "A" }]);
});

test("remount waits for a directory save, and late reads cannot replace the new settings", async (t) => {
    const old = Promise.withResolvers();
    const save = Promise.withResolvers();
    let settings = defaults;
    let reads = 0;
    const d = setup(t, {
        async settings(body) {
            if (body) {
                await save.promise;
                settings = { ...defaults, directory: body.directory };
            } else if (++reads === 1) return old.promise;
            return settings;
        },
    });
    const first = d.mount();
    d.unmount();
    await d.mount();
    const saving = d.updateDirectory("B");
    d.unmount();
    const current = d.mount();
    await setImmediate();
    assert.equal(reads, 2);
    save.resolve();
    await Promise.all([saving, current]);
    old.resolve(defaults);
    await first;
    assert.equal(d.state.directory.settings.directory, "B");
    assert.equal(d.state.canDownload, true);
});

test("bulk and individual retries skip existing tasks and apply out-of-order responses by full path", async (t) => {
    const submissions = [];
    const d = setup(t, {
        lookup(body) {
            if (body.name === "waiting.pt") return waiting(body);
            if (body.name === "absent.pt") return { state: "not_found" };
            return ready(body);
        },
        download(body) {
            submissions.push(body);
            if (submissions.length === 1) return { items: [
                { path: "b/x.pt", state: "removed" }, { path: "a/x.pt", state: "waiting", gid: "g2" },
            ] };
            if (submissions.length === 2) throw new Error("FluxDown 未启动");
            return { items: [{ path: "b/x.pt", state: "waiting", gid: "g3" }] };
        },
    });
    await d.mount();
    await d.scan(graph("a/x.pt", "waiting.pt", "absent.pt", "b/x.pt"));
    const bulk = d.download();
    const retry = d.state.items[3];
    assert.equal(retry.state, "submitting");
    assert.equal(downloadable(retry), false);
    await d.download();
    await bulk;
    assert.deepEqual(d.state.items.map((i) => i.state), ["waiting", "waiting", "not_found", "removed"]);
    await d.download([retry]);
    assert.equal(retry.error, "FluxDown 未启动");
    assert.equal(downloadable(retry), true);
    await d.download();
    assert.equal(retry.gid, "g3");
    assert.equal(retry.error, undefined);
    assert.deepEqual(submissions.map((s) => s.names), [["a/x.pt", "b/x.pt"], ["b/x.pt"], ["b/x.pt"]]);
});

test("polling recovers from outages, avoids overlapping requests, and refreshes once per completion batch", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const active = Promise.withResolvers();
    const polls = [];
    let refreshes = 0;
    const d = setup(t, {
        lookup: waiting,
        status(body) {
            polls.push(body);
            if (polls.length === 1) throw new Error("RPC 离线");
            if (polls.length === 2) return active.promise;
            return { items: body.names.map((path) => ({ path, state: "complete" })) };
        },
    }, () => { refreshes++; });
    await d.mount();
    await d.scan(graph("a.pt", "b.pt"));
    const [a, b] = d.state.items;
    t.mock.timers.tick(1499);
    assert.deepEqual(polls, []);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(a.state, "unavailable");
    assert.equal(a.error, "RPC 离线");
    assert.equal(downloadable(a), false);
    t.mock.timers.tick(1500);
    t.mock.timers.tick(4500);
    assert.deepEqual(polls, [{ names: ["a.pt", "b.pt"] }, { names: ["a.pt", "b.pt"] }]);
    active.resolve({ items: [
        { path: "a.pt", state: "active", completed: "2", total: "3", speed: "524288" },
        { path: "b.pt", state: "paused", error: "" }, { path: "unknown.pt", state: "complete" },
    ] });
    await setImmediate();
    assert.equal(a.error, undefined);
    assert.equal(taskLabel(a), "下载中 66% · 0.5 MB/s");
    assert.equal(taskLabel({ state: "active", completed: "1572864" }), "下载中 1.5 MB · 0.0 MB/s");
    assert.equal(downloadable(b), false);
    assert.equal(refreshes, 0);
    t.mock.timers.tick(1500);
    await setImmediate();
    assert.equal(a.state, "complete");
    assert.equal(b.state, "complete");
    assert.equal(downloadable(a), false);
    t.mock.timers.tick(6000);
    assert.equal(polls.length, 3);
    assert.equal(refreshes, 1);
});

test("reset aborts the lookup pool; late scan results and lookup errors cannot replace a newer workflow", async (t) => {
    const staleScan = Promise.withResolvers();
    const lookup = Promise.withResolvers();
    const signals = [];
    const d = setup(t, {
        scan({ names }, signal) {
            if (names[0] === "old.pt") {
                signals.push(signal);
                return staleScan.promise;
            }
            return { items: names.map((path) => ({ path, state: "pending" })) };
        },
        lookup(body, signal) {
            if (body.name === "new.pt") return ready(body);
            signals.push(signal);
            return lookup.promise;
        },
    });
    await d.mount();
    const old = d.scan(graph("old.pt"));
    const interrupted = d.scan(graph("a.pt", "b.pt", "c.pt", "d.pt"));
    await setImmediate();
    d.reset();
    assert.deepEqual(d.state.items, []);
    assert.equal(d.state.scanning, false);
    assert.equal(d.state.canDownload, true);
    assert.equal(d.state.message, "扫描当前工作流中的缺失 LoRA");
    await d.scan(graph("new.pt"));
    const changes = d.changes.length;
    staleScan.resolve({ items: [{ path: "old.pt" }] });
    lookup.reject(new Error("旧查询超时"));
    await Promise.all([old, interrupted]);
    assert.deepEqual(signals.map((s) => s.aborted), [true, true, true, true]);
    assert.equal(d.changes.length, changes);
    assert.deepEqual(d.state.items.map((i) => i.path), ["new.pt"]);
});

test("unmount stops polling; remount resumes existing tasks without accepting stale completion", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const old = Promise.withResolvers();
    let polls = 0;
    let refreshes = 0;
    const d = setup(t, {
        lookup: waiting,
        status: () => ++polls === 1 ? old.promise : { items: [{ path: "a.pt", state: "active" }] },
    }, () => { refreshes++; });
    await d.mount();
    await d.scan(graph("a.pt"));
    t.mock.timers.tick(1500);
    d.unmount();
    t.mock.timers.tick(4500);
    assert.equal(polls, 1);
    await d.mount();
    t.mock.timers.tick(1500);
    await setImmediate();
    old.resolve({ items: [{ path: "a.pt", state: "complete" }] });
    await setImmediate();
    assert.equal(d.state.items[0].state, "active");
    assert.equal(refreshes, 0);
    d.reset();
    t.mock.timers.tick(4500);
    assert.equal(polls, 2);
});

test("refresh failure after a workflow reset does not overwrite the new status", async (t) => {
    const refresh = Promise.withResolvers();
    const started = Promise.withResolvers();
    const d = setup(t, {
        download: () => ({ items: [{ path: "a.pt", state: "complete" }] }),
    }, () => {
        started.resolve();
        return refresh.promise;
    });
    await d.mount();
    await d.scan(graph("a.pt"));
    const submitting = d.download();
    await started.promise;
    assert.equal(d.state.items[0].state, "complete");
    d.reset();
    await d.scan(graph());
    refresh.reject(new Error("旧工作流刷新失败"));
    await submitting;
    assert.equal(d.state.message, "当前工作流没有缺失的 LoRA");
});

test("discarding an in-flight submission neither locks the next mount nor resurrects its task", async (t) => {
    const stale = Promise.withResolvers();
    const d = setup(t, { download: () => stale.promise });
    await d.mount();
    await d.scan(graph("a.pt"));
    const request = d.download();
    d.unmount();
    await d.mount();
    assert.equal(downloadable(d.state.items[0]), true);
    stale.resolve({ items: [{ path: "a.pt", state: "waiting", gid: "old" }] });
    await request;
    assert.equal(d.state.items[0].state, "ready");
    assert.equal(d.state.items[0].gid, undefined);
});

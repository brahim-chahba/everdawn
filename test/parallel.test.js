import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgent } from "../src/agent.js";
import { validateParts } from "../src/parallel.js";
import { roleLogs } from "../src/roles.js";
import { ToolRunner } from "../src/tools.js";
import { missionState } from "../src/watch.js";
import { createRun } from "../src/workspace.js";

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-parallel-"));
  const source = path.join(root, "source");
  await mkdir(source);
  await writeFile(path.join(source, "shared.txt"), "one\ntwo\nthree\n");
  await writeFile(path.join(source, "old.txt"), "old\n");
  for (const args of [["init", "--quiet"], ["add", "."], ["-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "--quiet", "-m", "x"]]) assert.equal(spawnSync("git", args, { cwd: source }).status, 0);
  return createRun(source, "edit", "codex", path.join(root, "home"));
}

const tool = (id, name, args) => ({ kind: "tool", id, tool: name, args });
const write = (file, content) => tool(`w-${file}-${content.length}`, "write", { path: file, content });
const final = (summary = "done") => ({ kind: "final", summary });
const part = (text, files, after = []) => ({ text, status: "pending", files, after });

// Scripts by agent: "planner", "writer" (puts it together) and "1", "2", … for the parts.
function scripted(scripts) {
  const seen = {};
  const providerCall = async (_provider, prompt, workspace) => {
    const name = /^You are the planner/.test(prompt) ? "planner" : /^You are writer (\d+)/.exec(prompt)?.[1] ?? "writer";
    (seen[name] ??= []).push(prompt);
    const next = scripts[name]?.[seen[name].length - 1];
    assert.ok(next, `unexpected call by ${name}`);
    return JSON.stringify(typeof next === "function" ? await next(workspace) : next);
  };
  return { seen, providerCall };
}
const start = (run, script, options = {}) => runAgent(run, new ToolRunner(run), "Build it", { providerCall: script.providerCall, plan: {}, parallel: 2, ...options });
const logged = async (run, type) => (await run.log.read()).filter((event) => event.type === type).map((event) => event.data);
const content = (run, file) => readFile(path.join(run.workspace, file), "utf8");

test("writers work at the same time, a dependent part sees the merged work, and one writer finishes", async () => {
  const run = await fixture();
  let here = 0;
  let together;
  const both = new Promise((resolve) => { together = resolve; });
  // This hangs if the two writers do not run at the same time.
  const meet = (reply) => async (workspace) => { assert.notEqual(workspace, run.workspace); if (++here === 2) together(); await both; return reply; };
  const script = scripted({
    planner: [{ kind: "plan", steps: [part("make a", ["a.txt"]), part("make b", ["b.txt"]), part("use a and b", ["c.txt", "a.txt"], [1, 2])] }],
    1: [meet(write("a.txt", "A\n")), final("made a")],
    2: [meet(write("b.txt", "B\n")), final()],
    3: [async (workspace) => { assert.equal(await readFile(path.join(workspace, "b.txt"), "utf8"), "B\n"); return write("c.txt", "C\n"); }, tool("m", "move", { from: "a.txt", to: "lib/a.txt" }), final()],
    writer: [final("all fits")],
  });
  const result = await start(run, script);
  assert.deepEqual([result.summary, result.openSteps], ["all fits", 0]);
  assert.deepEqual([await content(run, "lib/a.txt"), await content(run, "b.txt"), await content(run, "c.txt"), await content(run, "shared.txt")], ["A\n", "B\n", "C\n", "one\ntwo\nthree\n"]);
  await assert.rejects(access(path.join(run.workspace, "a.txt")), "a file moved by a later part is gone");
  assert.match(script.seen.writer[0], /already merged into this workspace/);
  assert.match(script.seen.writer[0], /made a/);
  assert.match(script.seen["1"][0], /2\. make b \[files: b\.txt\]/, "a writer knows what the others do");
  assert.deepEqual((await roleLogs(run)).map(({ agent }) => agent).sort(), ["planner", "writer-1", "writer-2", "writer-3"]);
});

test("edits to one file merge; a real conflict is written again on top of the merged work", async () => {
  const run = await fixture();
  const edit = (id, from, to) => tool(id, "patch", { path: "shared.txt", old: from, new: to });
  const script = scripted({
    planner: [{ kind: "plan", steps: [part("first line", ["one.md"]), part("third line", ["two.md"]), part("first line too", ["three.md"])] }],
    1: [edit("p", "one", "ONE"), final()],
    2: [edit("p", "three", "THREE"), final()],
    3: [edit("p", "one", "uno"), async () => { while (!(await logged(run, "part.merged")).some((item) => item.part === 1)) await new Promise((resolve) => setTimeout(resolve, 20)); return final(); }, async (workspace) => { assert.match(await readFile(path.join(workspace, "shared.txt"), "utf8"), /^ONE\ntwo\nTHREE/); return edit("p", "ONE", "ONE uno"); }, final()],
    writer: [final()],
  });
  // One after the other would hide the conflict, so all three start together.
  await start(run, script, { parallel: 3 });
  const conflicts = await logged(run, "part.conflict");
  assert.deepEqual(conflicts, [{ part: 3, files: ["shared.txt"] }]);
  assert.equal((await logged(run, "part.merged")).length, 3);
});

test("a failed part and what waits for it stay open for the finishing writer", async () => {
  const run = await fixture();
  const script = scripted({
    planner: [{ kind: "plan", steps: [part("breaks", ["a.txt"]), part("needs it", ["b.txt"], [1]), part("works", ["c.txt"])] }],
    1: [() => { throw new Error("model not found"); }],
    3: [write("c.txt", "C\n"), tool("d", "remove", { path: "old.txt" }), final()],
    writer: [final()],
  });
  const result = await start(run, script);
  assert.equal(result.openSteps, 2);
  assert.deepEqual((await logged(run, "part.failed")).map((item) => item.part), [1, 2]);
  const events = await run.log.read();
  const span = missionState(events, await roleLogs(run), false).spans.find(({ agent }) => agent === "writer-1");
  assert.equal(span.to, events.find((event) => event.type === "part.failed").time, "its lane in Mission Control ends where it gave up");
  await assert.rejects(access(path.join(run.workspace, "old.txt")));
});

test("the owner can stop all writers at once", async () => {
  const run = await fixture();
  const controller = new AbortController();
  const hang = () => { setTimeout(() => controller.abort(), 20); return new Promise(() => {}); };
  const script = scripted({ planner: [{ kind: "plan", steps: [part("a", ["a"]), part("b", ["b"])] }], 1: [hang], 2: [hang] });
  assert.equal((await start(run, script, { signal: controller.signal })).stopped, "stopped-by-owner");
});

test("a stop just before a model call is not lost", async () => {
  const run = await fixture();
  const controller = new AbortController();
  const append = run.log.append.bind(run.log);
  run.log.append = async (type, data) => { const event = await append(type, data); if (type === "provider.call.started") controller.abort(); return event; };
  const result = await runAgent(run, new ToolRunner(run), "task", { signal: controller.signal, providerCall: () => assert.fail("the model was called after the stop") });
  assert.equal(result.stopped, "stopped-by-owner");
});

test("a split that would collide goes back to the planner", async () => {
  const wrong = [
    [[part("a", ["x"]), part("b", ["x"])], /both change x/],
    [[part("a", ["x"], [2]), part("b", ["y"])], /may only list earlier/],
    [[part("a", [])], /needs "files"/],
    [[], /1 to 8 parts/],
  ];
  for (const [steps, message] of wrong) assert.throws(() => validateParts(steps), message);
  assert.equal(validateParts([part("a", ["x"]), part("b", ["y"], [1]), part("c", ["x"], [2])]).length, 3, "waiting through another part counts");
  const run = await fixture();
  const script = scripted({ planner: [{ kind: "plan", steps: wrong[0][0] }, { kind: "plan", steps: [part("all of it", ["x"])] }], writer: [final()] });
  await start(run, script);
  assert.match(script.seen.planner[1], /both change x/);
});

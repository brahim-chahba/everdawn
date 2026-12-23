import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgent, validatePlan } from "../src/agent.js";
import { buildContext, compactEvent, contextBudget, estimateTokens } from "../src/context.js";
import { ToolRunner } from "../src/tools.js";
import { createRun, switchProvider } from "../src/workspace.js";

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
}

async function fixture(files) {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-context-"));
  const source = path.join(root, "source");
  await mkdir(source);
  git(source, "init", "--quiet");
  git(source, "config", "user.name", "Test");
  git(source, "config", "user.email", "test@example.com");
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(source, name), text);
  git(source, "add", ".");
  git(source, "commit", "--quiet", "-m", "baseline");
  return createRun(source, "edit", "local", path.join(root, "home"));
}

// 40 KB of quotes and newlines: its JSON encoding is far larger than its length.
const bulky = Array.from({ length: 2000 }, (_, index) => `line "${index}" of the big file`).join("\n");

test("context budget defaults per provider and takes the owner's override", () => {
  assert.equal(contextBudget("local", {}), 8_000);
  assert.equal(contextBudget("claude", {}), 32_000);
  assert.equal(contextBudget("local", { EVERDAWN_LOCAL_CONTEXT_TOKENS: "4096" }), 4096);
  assert.equal(contextBudget("local", { EVERDAWN_LOCAL_CONTEXT_TOKENS: "nope" }), 8_000);
});

test("older events compact to one line that keeps ids and paths but drops bodies", () => {
  const line = compactEvent({ seq: 7, type: "tool.result", data: { tool: "read", operationId: "r1", result: { path: "big.txt", content: bulky } } });
  assert.match(line, /^#7 tool\.result .*operationId:r1.*path:big\.txt/);
  assert.match(line, /content:<\d+ chars>/);
  assert.ok(line.length <= 240);
});

test("every prompt fits the provider budget, keeps the latest result and is deterministic", async () => {
  const run = await fixture({ "big.txt": bulky });
  const tools = new ToolRunner(run);
  const previous = process.env.EVERDAWN_LOCAL_CONTEXT_TOKENS;
  process.env.EVERDAWN_LOCAL_CONTEXT_TOKENS = "3000";
  try {
    let calls = 0;
    await runAgent(run, tools, "read the big file repeatedly, then rewrite it", {
      providerCall: async () => {
        calls += 1;
        if (calls <= 5) return JSON.stringify({ kind: "tool", id: `read-${calls}`, tool: "read", args: { path: "big.txt", start: 1, end: 2000 } });
        if (calls === 6) return JSON.stringify({ kind: "tool", id: "rewrite", tool: "write", args: { path: "big.txt", content: bulky.toUpperCase() } });
        return JSON.stringify({ kind: "final", summary: "done" });
      },
    });
  } finally {
    if (previous === undefined) delete process.env.EVERDAWN_LOCAL_CONTEXT_TOKENS;
    else process.env.EVERDAWN_LOCAL_CONTEXT_TOKENS = previous;
  }
  const started = (await run.log.read()).filter((event) => event.type === "provider.call.started");
  assert.equal(started.length, 7);
  for (const event of started) {
    assert.equal(event.data.budgetTokens, 3000);
    assert.ok(event.data.promptTokens <= 3000, `prompt ${event.data.promptTokens} tokens exceeds budget`);
  }

  const context = await buildContext(run, 3000 * 4 - 1500);
  assert.match(JSON.stringify(context.lastToolOutcome), /rewrite/);
  assert.equal(context.diffTruncated, true);
  assert.match(context.diffStat, /big\.txt/);
  assert.ok(context.events.some((item) => typeof item === "string" && /read-1/.test(item)) || context.omittedEvents > 0, "old reads are compacted or omitted");
  assert.deepEqual(await buildContext(run, 3000 * 4 - 1500), context, "same run state gives the same context");
});

test("a generous budget keeps recent events in full", async () => {
  const run = await fixture({ "small.txt": "hi\n" });
  const tools = new ToolRunner(run);
  await tools.invoke("read", { path: "small.txt" }, { operationId: "r1" });
  await tools.invoke("patch", { path: "small.txt", old: "hi", new: "hello" }, { operationId: "p1" });
  const context = await buildContext(run, 32_000 * 4);
  assert.equal(context.diffTruncated, undefined);
  assert.match(context.diff, /\+hello/);
  assert.equal(context.lastToolOutcome.data.operationId, "p1");
  assert.ok(context.events.every((item) => typeof item === "object"));
  assert.ok(context.events.some((item) => item.data?.operationId === "r1" && item.type === "tool.result"));
  assert.equal(estimateTokens("abcd"), 1);
});

test("a plan is recorded, survives a provider switch, and its open steps are reported", async () => {
  const run = await fixture({ "small.txt": "hi\n" });
  const tools = new ToolRunner(run);
  let calls = 0;
  await runAgent(run, tools, "edit then test", {
    providerCall: async () => {
      calls += 1;
      if (calls === 1) return JSON.stringify({ kind: "plan", steps: ["edit small.txt", "check the diff"] });
      if (calls === 2) return JSON.stringify({ kind: "tool", id: "p1", tool: "patch", args: { path: "small.txt", old: "hi", new: "hello" } });
      if (calls === 3) return JSON.stringify({ kind: "plan", steps: [{ text: "edit small.txt", status: "done" }, { text: "check the diff", status: "pending" }] });
      return JSON.stringify({ kind: "final", summary: "handing over" });
    },
  });
  await switchProvider(run, "claude");
  let seen;
  const result = await runAgent(run, tools, "continue", {
    providerCall: async (provider, prompt) => {
      assert.equal(provider, "claude");
      seen = JSON.parse(prompt.match(/^\{"run".*$/m)[0]).plan;
      return JSON.stringify({ kind: "final", summary: "stopped early" });
    },
  });
  assert.deepEqual(seen, [{ text: "edit small.txt", status: "done" }, { text: "check the diff", status: "pending" }]);
  assert.equal(result.openSteps, 1);
  const events = await run.log.read();
  assert.equal(events.filter((event) => event.type === "plan.updated").length, 2);
  assert.equal(events.at(-1).data.openSteps, 1);
});

test("malformed plans are rejected", () => {
  assert.throws(() => validatePlan([]), /1 to 20/);
  assert.throws(() => validatePlan(Array(21).fill("x")), /1 to 20/);
  assert.throws(() => validatePlan([{ text: "x", status: "approved" }]), /unknown step status/);
  assert.throws(() => validatePlan([{ text: "x".repeat(301) }]), /1 to 300/);
  assert.deepEqual(validatePlan([" tidy "]), [{ text: "tidy", status: "pending" }]);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgent } from "../src/agent.js";
import { loadRouting, phaseOf } from "../src/routing.js";
import { ToolRunner } from "../src/tools.js";
import { createRun } from "../src/workspace.js";

async function fixture(routing, provider = "codex") {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-routing-"));
  const source = path.join(root, "source");
  const home = path.join(root, "home");
  await mkdir(source);
  for (const args of [["init", "--quiet"], ["config", "user.name", "Test"], ["config", "user.email", "t@example.com"]]) spawnSync("git", args, { cwd: source });
  await writeFile(path.join(source, "hello.txt"), "hello\n");
  spawnSync("git", ["add", "."], { cwd: source });
  spawnSync("git", ["commit", "--quiet", "-m", "baseline"], { cwd: source });
  await mkdir(home, { recursive: true });
  if (routing) await writeFile(path.join(home, "routing.json"), JSON.stringify(routing));
  return { home, run: await createRun(source, "edit", provider, home) };
}

const quota = () => Object.assign(new Error("usage limit reached"), { status: 429 });
const routed = async (run) => (await run.log.read()).filter((event) => event.type === "routing.decision").map((event) => event.data);

test("routing.json is optional and validated", async () => {
  const { home } = await fixture(null);
  assert.equal(await loadRouting(home), null);
  await writeFile(path.join(home, "routing.json"), JSON.stringify({ phases: { review: "claude" } }));
  await assert.rejects(loadRouting(home), /unknown phase review/);
  await writeFile(path.join(home, "routing.json"), JSON.stringify({ phases: { plan: "gpt" } }));
  await assert.rejects(loadRouting(home), /provider/i);
  await writeFile(path.join(home, "routing.json"), JSON.stringify({ fallback: { outage: ["claude"] } }));
  await assert.rejects(loadRouting(home), /unknown failure category outage/);
  await writeFile(path.join(home, "routing.json"), "{");
  await assert.rejects(loadRouting(home), /Invalid routing\.json/);
});

test("the phase comes only from the recorded plan", () => {
  assert.equal(phaseOf(null), "plan");
  assert.equal(phaseOf([{ text: "a", status: "done" }, { text: "b", status: "pending" }]), "implement");
  assert.equal(phaseOf([{ text: "a", status: "done" }]), "verify");
});

test("each phase runs on its configured provider, switching through a checkpoint", async () => {
  const { run } = await fixture({ phases: { plan: "claude", implement: "codex", verify: "cloud" } });
  const seen = [];
  const result = await runAgent(run, new ToolRunner(run), "rename greeting", {
    providerCall: async (provider) => {
      seen.push(provider);
      if (seen.length === 1) return JSON.stringify({ kind: "plan", steps: ["edit hello.txt"] });
      if (seen.length === 2) return JSON.stringify({ kind: "tool", id: "e1", tool: "patch", args: { path: "hello.txt", old: "hello", new: "Everdawn" } });
      if (seen.length === 3) return JSON.stringify({ kind: "plan", steps: [{ text: "edit hello.txt", status: "done" }] });
      return JSON.stringify({ kind: "final", summary: "verified" });
    },
  });
  assert.deepEqual(seen, ["claude", "codex", "codex", "cloud"]);
  assert.equal(result.summary, "verified");
  assert.deepEqual((await routed(run)).map(({ phase, from, to, rule }) => [phase, from, to, rule]), [
    ["plan", "codex", "claude", "phases.plan"],
    ["implement", "claude", "codex", "phases.implement"],
    ["verify", "codex", "cloud", "phases.verify"],
  ]);
  const switches = (await run.log.read()).filter((event) => event.type === "provider.switch");
  assert.equal(switches.length, 3);
  assert.ok(switches.every((event) => event.data.checkpoint));
});

test("a configured failure category falls back and retries the same step; others still stop the run", async () => {
  const { run } = await fixture({ phases: { implement: "codex" }, fallback: { quota: ["codex", "claude"] } });
  const seen = [];
  const result = await runAgent(run, new ToolRunner(run), "task", {
    providerCall: async (provider) => {
      seen.push(provider);
      if (provider === "codex") throw quota();
      return seen.length === 2
        ? JSON.stringify({ kind: "plan", steps: ["edit"] })
        : JSON.stringify({ kind: "final", summary: "done on claude" });
    },
  });
  // codex fails, claude retries step 1 and plans; the implement phase would pick codex, but it failed this run.
  assert.deepEqual(seen, ["codex", "claude", "claude"]);
  assert.equal(result.steps, 2);
  assert.deepEqual((await routed(run)).map(({ category, to, rule }) => [category, to, rule]), [["quota", "claude", "fallback.quota"]]);

  const { run: bare } = await fixture({ fallback: { quota: ["claude"] } });
  await assert.rejects(runAgent(bare, new ToolRunner(bare), "task", {
    providerCall: async () => { throw new Error("internal provider bug"); },
  }), /internal provider bug/);
  assert.deepEqual(await routed(bare), []);

  const { run: exhausted } = await fixture({ fallback: { quota: ["claude"] } });
  await assert.rejects(runAgent(exhausted, new ToolRunner(exhausted), "task", { providerCall: async () => { throw quota(); } }), /usage limit/);
  assert.equal((await routed(exhausted)).length, 1, "each fallback provider is tried once");
});

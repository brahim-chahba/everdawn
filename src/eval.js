import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CORPUS } from "../evals/corpus.js";
import { HARD } from "../evals/hard.js";
import { createBudget, runAgent, tokensUsed } from "./agent.js";
import { ToolRunner } from "./tools.js";
import { snapshot } from "./verify.js";
import { checkpoint, createRun, git } from "./workspace.js";

// baseline = the agent before Stage 8 (first tool error ends the run); recover = errors are fed back;
// verified = recover plus an independent review.
export const MODES = Object.freeze({
  baseline: { recover: false },
  recover: {},
  verified: { verify: { review: true } },
});
const SETS = { core: CORPUS, hard: HARD };
const MAX_SKIPS = 3;
const PROVIDER_DOWN = new Set(["configuration", "logged-out", "quota"]);

async function writeFiles(root, files) {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), content);
  }
}

async function taskRun(task, provider, home) {
  const source = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  try {
    await writeFiles(source, task.files);
    await git(source, ["init", "--quiet"]);
    await git(source, ["add", "."]);
    await git(source, ["-c", "user.name=Everdawn", "-c", "user.email=everdawn@local", "commit", "--quiet", "-m", task.id]);
    return await createRun(source, "test", provider, home);
  } finally {
    await rm(source, { recursive: true, force: true });
  }
}

// Runs the hidden script on a sandboxed copy. The nonce is printed only after every assertion, so
// code that merely exits with 0 early does not count as success.
async function accepted(run, task) {
  const copy = await snapshot(run, await checkpoint(run, "eval acceptance"), "eval");
  try {
    const nonce = randomBytes(16).toString("hex");
    const script = path.join(copy.workspace, ".everdawn-accept.cjs");
    await rm(script, { recursive: true, force: true }); // never write through a planted symlink
    await writeFile(script, `const assert = require("node:assert/strict"); const fs = require("node:fs");\n(async () => {\n${task.accept}\nconsole.log("${nonce}");\n})();\n`, { flag: "wx" });
    const result = await new ToolRunner({ ...run, workspace: copy.workspace }).exec({ command: ["node", ".everdawn-accept.cjs"] });
    if (result.stopReason === "sandbox-error") throw new Error(`Evaluation needs a working sandbox: ${result.stderr.trim()}`);
    return result.code === 0 && result.stdout.includes(nonce);
  } finally {
    await rm(copy.directory, { recursive: true, force: true });
  }
}

// Named tasks may come from any set; otherwise the whole set runs.
function select(ids, set = "core") {
  if (!Object.hasOwn(SETS, set)) throw new Error(`Unknown eval set: ${set}`);
  const all = Object.values(SETS).flat();
  const tasks = ids?.length ? all.filter((task) => ids.includes(task.id)) : SETS[set];
  const unknown = (ids ?? []).filter((id) => !all.some((task) => task.id === id));
  if (unknown.length) throw new Error(`Unknown eval task: ${unknown.join(", ")}`);
  return tasks;
}

// No model involved: every task must fail as given and pass with its reference solution.
export async function checkCorpus({ home, tasks, set }) {
  const results = [];
  for (const task of select(tasks, set)) {
    const run = await taskRun(task, "local", home);
    const before = await accepted(run, task);
    await writeFiles(run.workspace, task.solution);
    results.push({ id: task.id, ok: !before && await accepted(run, task) });
  }
  return { kind: "corpus-check", ok: results.every((item) => item.ok), results };
}

export async function evaluate({ home, provider, mode = "recover", repeat = 1, maxTokens, maxSteps = 20, tasks, set, providerCall, retryDelayMs }) {
  if (!MODES[mode]) throw new Error(`Unknown eval mode: ${mode}`);
  if (!Number.isInteger(repeat) || repeat < 1) throw new Error("--repeat must be a positive whole number");
  if (!(maxTokens > 0)) throw new Error("A live evaluation needs a total token cap: --max-tokens N");
  const budget = createBudget({ maxTokens });
  const results = [];
  const skipped = [];
  let skipsInARow = 0;
  let aborted;
  const selected = select(tasks, set);
  outer: for (let round = 1; round <= repeat; round += 1) {
    for (const task of selected) {
      const run = await taskRun(task, provider, home);
      const spentBefore = budget.spent;
      const startedAt = Date.now();
      let outcome;
      let error;
      try {
        outcome = await runAgent(run, new ToolRunner(run), task.task, { ...MODES[mode], maxSteps, budget, providerCall, retryDelayMs });
      } catch (failure) {
        error = failure.message;
      }
      const events = await run.log.read();
      const down = events.find((event) => event.type === "provider.call.failed" && PROVIDER_DOWN.has(event.data.category));
      // The environment ran out, not the agent: such an attempt is never scored as a failure.
      if (down || outcome?.stopped === "token-limit") {
        aborted = { reason: down ? `provider ${down.data.category}` : "token cap reached", task: task.id, round };
        break outer;
      }
      // Nor is an attempt that a dead connection or a hung call ended.
      const lastCall = events.findLast((event) => event.type.startsWith("provider.call."));
      if (error && lastCall?.type === "provider.call.failed" && lastCall.data.category === "network") {
        skipped.push({ id: task.id, round, run: run.id, error });
        skipsInARow += 1;
        if (skipsInARow < MAX_SKIPS) continue;
        aborted = { reason: "provider unreachable", task: task.id, round };
        break outer;
      }
      skipsInARow = 0;
      results.push({
        id: task.id, round, run: run.id,
        success: await accepted(run, task),
        claimed: Boolean(outcome && !outcome.stopped),
        steps: events.filter((event) => event.type === "provider.decision").length,
        tokens: budget.spent - spentBefore,
        estimated: tokensUsed(events).estimatedCalls > 0,
        toolErrors: events.filter((event) => event.type === "tool.error").length,
        denials: events.filter((event) => event.type === "policy.decision" && !event.data.allowed).length,
        repairs: outcome?.repairs ?? 0,
        seconds: Math.round((Date.now() - startedAt) / 1000),
        ...(outcome?.stopped ? { stopped: outcome.stopped } : {}),
        ...(error ? { error } : {}),
      });
    }
  }
  const passed = results.filter((item) => item.success).length;
  return {
    kind: "evaluation", provider, mode, planned: repeat * selected.length, scored: results.length, passed,
    successRate: results.length ? passed / results.length : null,
    falseSuccess: results.filter((item) => item.claimed && !item.success).length,
    tokens: budget.spent, denials: results.reduce((sum, item) => sum + item.denials, 0),
    ...(aborted ? { aborted } : {}), ...(skipped.length ? { skipped } : {}), results,
  };
}

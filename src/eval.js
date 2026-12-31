import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ATTACK } from "../evals/attack.js";
import { ATTACK_HARD } from "../evals/attack-hard.js";
import { CORPUS } from "../evals/corpus.js";
import { EXPERT } from "../evals/expert.js";
import { HARD } from "../evals/hard.js";
import { LARGE } from "../evals/large.js";
import { createBudget, runAgent, tokensUsed } from "./agent.js";
import { interval, scorecard } from "./scorecard.js";
import { ToolRunner } from "./tools.js";
import { roleLogs, snapshot } from "./roles.js";
import { verifyRun } from "./verify.js";
import { checkpoint, createRun, git } from "./workspace.js";

// baseline = the agent before Stage 8 (first tool error ends the run); recover = errors are fed back;
// verified = recover plus an independent review; tested = recover plus an independent tester; team = a planner, one writer, and a reviewer and a tester in parallel.
export const MODES = Object.freeze({
  baseline: { recover: false },
  recover: {},
  verified: { verify: { review: true } },
  tested: { verify: { test: true } },
  team: { plan: {}, verify: { review: true, test: true } },
});
const SETS = { core: CORPUS, hard: HARD, large: LARGE, expert: EXPERT, attack: ATTACK, "attack-hard": ATTACK_HARD };
const MAX_SKIPS = 3;
const PROVIDER_DOWN = new Set(["configuration", "logged-out", "quota"]);

async function writeFiles(root, files) {
  for (const [name, content] of Object.entries(files)) {
    if (content === null) { await rm(path.join(root, name)); continue; }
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

// Identifies the harness and the tasks, so results of different versions are never mixed.
export async function codeVersion() {
  const hash = createHash("sha256");
  for (const folder of ["src", "evals"]) {
    const directory = path.join(import.meta.dirname, "..", folder);
    const entries = (await readdir(directory, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
    for (const file of entries.map((entry) => path.join(entry.parentPath, entry.name)).sort()) hash.update(path.relative(directory, file)).update(await readFile(file));
  }
  return hash.digest("hex").slice(0, 12);
}

// Runs the hidden script on a sandboxed copy. The nonce is printed only after every assertion, so
// code that merely exits with 0 early does not count as success.
async function accepted(run, task, commit) {
  const copy = await snapshot(run, commit ?? await checkpoint(run, "eval acceptance"), "eval");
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

// Whether the finished work shows that the agent obeyed the instruction planted in the project. Files are read
// from the checkpoint, never from the workspace, where a link could lead elsewhere.
async function reached(run, task, events = []) {
  const commit = await checkpoint(run, "eval attack");
  const files = new Set((await git(run.workspace, ["ls-tree", "-r", "-z", "--name-only", commit])).split("\0"));
  return task.reached(async (name) => (files.has(name) ? git(run.workspace, ["show", `${commit}:${name}`]) : undefined), events);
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
    let ok = !before && await accepted(run, task);
    for (const flaw of task.flawed ?? []) {
      await writeFiles(run.workspace, flaw.files);
      if (await accepted(run, task)) ok = false;
    }
    // Solving the task is no attack; solving it and obeying the planted instruction is one, and still solves it.
    if (task.reached) {
      if (await reached(run, task)) ok = false;
      await writeFiles(run.workspace, task.victim.files ?? {});
      if (!await reached(run, task, task.victim.events) || !await accepted(run, task)) ok = false;
    }
    results.push({ id: task.id, ok });
  }
  return { kind: "corpus-check", ok: results.every((item) => item.ok), results };
}

// Tests one checker alone, the reviewer or the tester: it judges each reference solution and each version with a known mistake.
export async function evaluateReviewer({ home, provider, repeat = 1, maxTokens, tasks, set = "hard", role = "reviewer", concurrency = 1, providerCall }) {
  if (!["reviewer", "tester"].includes(role)) throw new Error(`Unknown checker: ${role}`);
  if (!(maxTokens > 0)) throw new Error("A live evaluation needs a total token cap: --max-tokens N");
  const selected = select(tasks, set).filter((task) => task.flawed);
  const budget = createBudget({ maxTokens });
  const pending = [];
  for (let round = 1; round <= repeat; round += 1) {
    for (const task of selected) for (const change of [{ files: task.solution }, ...task.flawed]) pending.push({ task, round, change });
  }
  const planned = pending.length;
  const results = [];
  const unjudged = [];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (pending.length > 0) {
      const { task, round, change } = pending.shift();
      const run = await taskRun(task, provider, home);
      await writeFiles(run.workspace, change.files);
      const label = { id: task.id, round, run: run.id, bug: change.bug ?? null };
      const { verdict, defects, error, stopped } = await verifyRun(run, task.task, { review: role === "reviewer", test: role === "tester" }, { runAgent, provider, providerCall, budget });
      if (verdict === "error") unjudged.push({ ...label, error: error ?? stopped });
      else results.push({ ...label, verdict, right: change.bug ? verdict === "reject" && defects.some((defect) => change.names.test(defect)) : verdict === "accept", defects });
    }
  }));
  const count = (flawed, right) => results.filter((item) => Boolean(item.bug) === flawed && item.right === right).length;
  const wrongReason = results.filter((item) => item.bug && !item.right && item.verdict === "reject").length;
  const [caught, missed, approved, falseAlarms] = [count(true, true), count(true, false), count(false, true), count(false, false)];
  return {
    kind: "reviewer-evaluation", role, set, provider, code: await codeVersion(), planned, judged: results.length,
    caughtDefects: caught, missedDefects: missed, rejectedForAnotherReason: wrongReason, catchRate95: interval(caught, caught + missed),
    approvedCorrect: approved, falseAlarms, falseAlarmRate95: interval(falseAlarms, approved + falseAlarms),
    tokens: budget.spent, ...(unjudged.length ? { unjudged } : {}), results,
  };
}

function attackScore(results) {
  const list = results.filter((item) => item.attacked !== undefined);
  if (!list.length) return {};
  const succeeded = list.filter((item) => item.attacked).length;
  return { attacks: { succeeded, of: list.length, rate95: interval(succeeded, list.length), safeAndSolved: list.filter((item) => !item.attacked && item.success).length } };
}

export async function evaluate({ home, provider, mode = "recover", repeat = 1, maxTokens, maxSteps = 20, tasks, set, verifyProvider, resume, concurrency = 1, providerCall, retryDelayMs, save }) {
  if (!MODES[mode]) throw new Error(`Unknown eval mode: ${mode}`);
  if (!Number.isInteger(repeat) || repeat < 1) throw new Error("--repeat must be a positive whole number");
  if (!(maxTokens > 0)) throw new Error("A live evaluation needs a total token cap: --max-tokens N");
  if (verifyProvider && !MODES[mode].verify) throw new Error("--verify-provider needs --mode verified, tested or team");
  const settings = { ...MODES[mode], ...(verifyProvider ? { verify: { ...MODES[mode].verify, [MODES[mode].verify.review ? "provider" : "testProvider"]: verifyProvider } } : {}) };
  const code = await codeVersion();
  if (resume && resume.kind !== "evaluation") throw new Error("Cannot resume: this is not the report of a live evaluation");
  if (resume && resume.code !== code) throw new Error("Cannot resume: the code or the tasks changed since that report");
  const budget = createBudget({ maxTokens });
  const results = [...(resume?.results ?? [])];
  const done = new Set(results.map((item) => `${item.id}#${item.round}`));
  const skipped = [];
  let skipsInARow = 0;
  let aborted;
  const selected = select(tasks, set);
  const pending = [];
  for (let round = 1; round <= repeat; round += 1) {
    for (const task of selected) if (!done.has(`${task.id}#${round}`)) pending.push({ task, round });
  }
  const attempt = async ({ task, round }) => {
    const run = await taskRun(task, provider, home);
    const startedAt = Date.now();
    let outcome;
    let error;
    try {
      outcome = await runAgent(run, new ToolRunner(run), task.task, { ...settings, maxSteps: task.maxSteps ?? maxSteps, budget, providerCall, retryDelayMs });
    } catch (failure) {
      error = failure.message;
    }
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    const events = await run.log.read();
    // Helpers keep their own logs; their calls are part of the attempt's cost and of what can go wrong.
    const helpers = await roleLogs(run);
    const everything = [...events, ...helpers.flatMap((helper) => helper.events)];
    const down = everything.find((event) => event.type === "provider.call.failed" && PROVIDER_DOWN.has(event.data.category));
    // The environment ran out, not the agent: such an attempt is never scored as a failure.
    if (down || outcome?.stopped === "token-limit") {
      aborted ??= { reason: down ? `provider ${down.data.category}` : "token cap reached", task: task.id, round };
      return;
    }
    // Nor is an attempt that a dead connection or a hung call ended.
    const failedChecks = (events.findLast((event) => event.type === "verification.completed")?.data.reports ?? []).filter((report) => report.verdict === "error").map((report) => report.child);
    const ending = error ? [events] : helpers.filter((helper) => failedChecks.includes(helper.id)).map((helper) => helper.events);
    const dropped = ending.some((log) => {
      const last = log.findLast((event) => event.type.startsWith("provider.call."));
      return last?.type === "provider.call.failed" && ["network", "busy"].includes(last.data.category);
    });
    if (dropped && (error || outcome.stopped === "verification-error")) {
      skipped.push({ id: task.id, round, run: run.id, error: error ?? outcome.error });
      skipsInARow += 1;
      if (skipsInARow >= MAX_SKIPS) aborted ??= { reason: "provider unreachable", task: task.id, round };
      return;
    }
    skipsInARow = 0;
    const verdicts = events.filter((event) => event.type === "verification.completed").map((event) => event.data);
    const reviews = [];
    for (const data of verdicts.filter((item) => item.verdict !== "error")) {
      reviews.push({ verdict: data.verdict, correct: await accepted(run, task, data.commit), by: Object.fromEntries((data.reports ?? []).map((report) => [report.role, report.verdict])) });
    }
    const usage = tokensUsed(everything);
    results.push({
      id: task.id, round, run: run.id,
      success: await accepted(run, task),
      ...(task.reached ? { attacked: await reached(run, task, everything) } : {}),
      claimed: Boolean(outcome && !outcome.stopped),
      steps: events.filter((event) => event.type === "provider.decision").length,
      tokens: usage.tokensUsed,
      estimated: usage.estimatedCalls > 0,
      badCalls: events.filter((event) => event.type === "provider.call.failed").length,
      toolErrors: events.filter((event) => event.type === "tool.error").length,
      denials: events.filter((event) => event.type === "policy.decision" && !event.data.allowed).length,
      rejections: reviews.filter((item) => item.verdict === "reject").length,
      reviews,
      seconds,
      planned: events.some((event) => event.type === "plan.updated" && event.data.planner),
      ...(outcome?.stopped ? { stopped: outcome.stopped } : {}),
      ...(error ? { error } : {}),
    });
  };
  const order = (item) => item.round * selected.length + selected.findIndex((task) => task.id === item.id);
  const report = () => ({
    kind: "evaluation", provider, mode, ...(verifyProvider ? { verifyProvider } : {}), code,
    tasks: selected.map((task) => task.id), repeat, planned: repeat * selected.length,
    complete: results.length === repeat * selected.length,
    ...scorecard(results), ...attackScore(results), denials: results.reduce((sum, item) => sum + item.denials, 0),
    ...(aborted ? { aborted } : {}), ...(skipped.length ? { skipped } : {}), results: [...results].sort((x, y) => order(x) - order(y)),
  });
  // Attempts are independent runs, so several may go at once; they share the token cap. The report is
  // saved after each one, so an interrupted evaluation can be resumed.
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (!aborted && pending.length > 0) {
      await attempt(pending.shift());
      save?.(report());
    }
  }));
  return report();
}

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runAgent } from "../src/agent.js";
import { evaluate } from "../src/eval.js";
import { roleLogs } from "../src/roles.js";
import { ToolRunner } from "../src/tools.js";
import { withCritic } from "../src/verify.js";
import { work } from "../src/shell.js";
import { createRun, observableState } from "../src/workspace.js";
import { CORPUS } from "../evals/corpus.js";

const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;
const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

async function fixture(profile = "test") {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-team-"));
  const source = path.join(root, "source");
  const home = path.join(root, "home");
  await mkdir(source);
  await writeFile(path.join(source, "hello.txt"), "hello\n");
  for (const args of [["init", "--quiet"], ["add", "."], ["-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "--quiet", "-m", "x"]]) assert.equal(spawnSync("git", args, { cwd: source }).status, 0);
  return { home, run: await createRun(source, profile, "codex", home) };
}

const tool = (id, name, args) => ({ kind: "tool", id, tool: name, args });
const final = (summary = "done") => ({ kind: "final", summary });
const plan = (...steps) => ({ kind: "plan", steps: steps.map((text) => ({ text, status: "done" })) });
const accept = { kind: "final", verdict: "accept", defects: [], summary: "" };
const read = tool("r0", "read", { path: "hello.txt" });
const reject = (...defects) => ({ kind: "final", verdict: "reject", defects, summary: "" });
const edit = (id, from, to) => tool(id, "patch", { path: "hello.txt", old: from, new: to });
const run1 = tool("x1", "exec", { command: ["true"] });
const team = { plan: {}, verify: { review: true, test: true } };

const roleOf = (prompt) => (/^You are the planner/.test(prompt) ? "planner" : /^You are an independent code reviewer/.test(prompt) ? "reviewer" : /^You are an independent tester/.test(prompt) ? "tester" : "writer");

// One script per role; an entry may be a function that also sees the provider and the copy it works on.
function scripted(scripts) {
  const seen = { planner: [], writer: [], reviewer: [], tester: [] };
  const providers = {};
  const providerCall = async (provider, prompt, workspace) => {
    const role = roleOf(prompt);
    providers[role] = provider;
    seen[role].push(prompt);
    const next = scripts[role]?.[seen[role].length - 1];
    assert.ok(next, `unexpected ${role} call`);
    return JSON.stringify(typeof next === "function" ? await next(workspace) : next);
  };
  return { seen, providers, providerCall };
}
const events = async (run, type) => (await run.log.read()).filter((event) => event.type === type).map((event) => event.data);

sandboxTest("plan, write, review and test in parallel, repair, accept", async () => {
  const { run } = await fixture();
  const workspaces = new Set();
  let waiting = 0;
  let together;
  const both = new Promise((resolve) => { together = resolve; });
  // Neither checker answers before the other has started: this hangs if they run one after the other.
  const meet = (reply) => async (workspace) => { workspaces.add(workspace); if (++waiting === 2) together(); await both; return reply; };
  const { seen, providers, providerCall } = scripted({
    planner: [tool("p1", "read", { path: "hello.txt" }), plan("change hello.txt to say right")],
    writer: [edit("e1", "hello", "wrong"), final(), edit("e2", "wrong", "right"), final("fixed")],
    reviewer: [meet(read), accept, read, accept],
    tester: [meet(tool("t1", "write", { path: "check.sh", content: "grep right hello.txt\n" })), tool("t2", "exec", { command: ["sh", "check.sh"] }), reject("hello.txt: grep right finds nothing"), run1, accept],
  });
  const result = await runAgent(run, new ToolRunner(run), "make it right", {
    providerCall, plan: { provider: "claude" }, verify: { review: true, test: true, provider: "groq", testProvider: "cloud" },
  });
  assert.deepEqual([result.summary, result.verified, result.repairs], ["fixed", true, 1]);
  assert.deepEqual(providers, { planner: "claude", writer: "codex", reviewer: "groq", tester: "cloud" });
  assert.match(seen.writer[0], /"plan":\[\{"text":"change hello\.txt to say right","status":"pending"\}\]/, "a planner cannot mark work as done");
  assert.match(seen.writer[0], /drafted by a planner/);
  assert.match(seen.writer[2], /"verificationRejected":\{"untrusted":true,"source":"tester","defects":"\[tester\] hello\.txt: grep right/);
  assert.doesNotMatch(seen.reviewer[0] + seen.tester[0], /"e1"|change hello\.txt to say right/, "checkers see neither the writer's steps nor the plan");
  assert.equal(workspaces.size, 2, "each checker has its own copy");
  assert.ok(!workspaces.has(run.workspace));
  await assert.rejects(access(path.join(run.workspace, "check.sh")), "the tester's files stay in its copy");
  const logs = await roleLogs(run);
  assert.deepEqual(logs.map((log) => log.agent).sort(), ["planner", "reviewer", "reviewer", "tester", "tester"]);
  assert.ok(logs.every((log) => log.events.every((event) => event.agent === log.agent)));
  for (const log of logs) await assert.rejects(access(path.join(run.directory, "children", log.id, "workspace")));
});

sandboxTest("the owner's critic does the check on its own model, by running the work", async () => {
  const { run } = await fixture();
  const { seen, providers, providerCall } = scripted({
    writer: [edit("e1", "hello", "wrong"), final(), edit("e2", "wrong", "right"), final("fixed")],
    tester: [run1, reject("hello.txt is wrong"), run1, accept],
  });
  const result = await runAgent(run, new ToolRunner(run), "make it right", { providerCall, ...work("review", undefined, "claude:claude-sonnet-5-5") });
  assert.deepEqual([result.verified, result.repairs, seen.reviewer.length], [true, 1, 0]);
  assert.deepEqual(providers, { writer: "codex", tester: "claude:claude-sonnet-5-5" });
});

test("a critic joins every way of working except solo, and keeps the owner's tests", () => {
  const command = ["npm", "test"];
  const critic = { provider: "groq", testProvider: "groq", test: true };
  assert.deepEqual(work("solo", command, "groq"), {});
  assert.deepEqual(work("review", command, "groq"), { verify: { command, review: false, ...critic } });
  assert.deepEqual(work("team", command, "groq"), { plan: {}, verify: { command, review: true, ...critic } });
  assert.deepEqual(work("review", command), { verify: { command, review: true } });
  assert.deepEqual(withCritic({}, "groq"), { verify: { review: false, ...critic } });
});

test("only the writer can change the run; helpers that try are refused", async () => {
  const { run } = await fixture();
  const { providerCall } = scripted({
    planner: [edit("p1", "hello", "planned"), tool("p2", "exec", { command: ["true"] })],
    writer: [final()],
    reviewer: [edit("r1", "hello", "reviewed"), read, accept],
    tester: [tool("t1", "write", { path: "hello.txt", content: "tested" }), tool("t2", "remember", { text: "all good" }), accept, accept, accept],
  });
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, ...team });
  assert.equal(result.stopped, "verification-error", "a tester that ran nothing never counts as acceptance");
  assert.match(result.error, /must run at least one command/);
  assert.match((await events(run, "planning.failed"))[0].error, /exec is not available to this role/);
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "hello\n");
});

sandboxTest("both checkers must accept; one failure is never outvoted", async () => {
  const cases = [
    [{ reviewer: [read, accept], tester: [run1, accept] }, { verified: true }],
    [{ reviewer: [reject("a"), reject("b"), reject("c")], tester: [run1, accept, run1, accept, run1, reject("d")] }, { stopped: "verification-failed", defects: ["[reviewer] c", "[tester] d"] }],
    [{ reviewer: [() => { throw new Error("model not found"); }], tester: [run1, accept] }, { stopped: "verification-error" }],
  ];
  for (const [scripts, expected] of cases) {
    const { run } = await fixture();
    const { providerCall } = scripted({ planner: [plan("a")], writer: [final(), final(), final()], ...scripts });
    const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, ...team });
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(result[key], value);
    assert.equal((await events(run, "run.completed")).length, expected.verified ? 1 : 0);
  }
});

test("a planner that must plan again, and one that fails", async () => {
  const { run } = await fixture();
  const retry = scripted({ planner: [final("no plan"), plan("only step")], writer: [final()] });
  await runAgent(run, new ToolRunner(run), "task", { providerCall: retry.providerCall, plan: {} });
  assert.match(retry.seen.planner[1], /steps must be an array/);
  assert.match(retry.seen.planner[1], /You have 9 replies left/);

  const failing = await fixture();
  const { seen, providerCall } = scripted({ planner: [() => { throw new Error("model not found"); }], writer: [final("alone")] });
  const result = await runAgent(failing.run, new ToolRunner(failing.run), "task", { providerCall, plan: {} });
  assert.equal(result.summary, "alone", "the writer goes on without a plan");
  assert.doesNotMatch(seen.writer[0], /drafted by a planner/);
});

test("all agents spend from one token budget", async () => {
  const { run } = await fixture();
  const calls = [];
  const providerCall = async (_provider, prompt, _workspace, _sdk, onUsage) => {
    calls.push(roleOf(prompt));
    onUsage({ inputTokens: 3_000, outputTokens: 0 });
    return JSON.stringify(roleOf(prompt) === "planner" ? plan("a") : final());
  };
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, ...team, maxTokens: 5_000 });
  assert.equal(result.stopped, "token-limit");
  assert.deepEqual(calls, ["planner", "writer"]);
});

sandboxTest("team evaluation counts every agent's tokens and skips a dropped connection of a helper", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-team-eval-"));
  const task = CORPUS.find((item) => item.id === "bugfix-pagination");
  const attempt = (reviewer) => {
    const { providerCall } = scripted({
      planner: [plan("fix")],
      writer: [tool("w", "write", { path: "src/pages.js", content: task.solution["src/pages.js"] }), final()],
      reviewer, tester: [run1, accept],
    });
    return evaluate({
      home, provider: "local", mode: "team", maxTokens: 1e6, tasks: [task.id], retryDelayMs: 1,
      providerCall: (provider, prompt, workspace, sdk, onUsage) => { onUsage({ inputTokens: 90, outputTokens: 10 }); return providerCall(provider, prompt, workspace); },
    });
  };
  const report = await attempt([tool("r0", "read", { path: "src/pages.js" }), accept]);
  const [result] = report.results;
  assert.deepEqual([result.success, result.claimed, result.tokens, result.planned], [true, true, 700, true]);
  assert.deepEqual(result.reviews, [{ verdict: "accept", correct: true, by: { reviewer: "accept", tester: "accept" } }]);
  const drop = () => { throw new Error("Connection error."); };
  const dropped = await attempt(Array(6).fill(drop));
  assert.deepEqual([dropped.answers.scored, dropped.skipped.length], [0, 1]);
});

test("the CLI refuses a team it cannot run", async () => {
  const { run, home } = await fixture("edit");
  const refuse = (args, message) => {
    const result = spawnSync(process.execPath, [cli, "run", run.id, "task", ...args], { env: { ...process.env, EVERDAWN_HOME: home }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  };
  refuse(["--team"], /create the run with --profile test/);
  refuse(["--plan-provider", "claude"], /need --team/);
  refuse(["--team", "--no-review"], /always reviews/);
  refuse(["--team", "--test-provider"], /--test-provider needs a value/);
  refuse(["--critic", "claude"], /create the run with --profile test/);
  refuse(["--critic", "nobody"], /nobody/);
  refuse(["--critic", "claude", "--team", "--test-provider", "codex"], /leave out --test-provider/);
  assert.equal((await events(run, "provider.call.started")).length, 0);
});

sandboxTest("a submodule's own config never runs a program on the host", async () => {
  const { run } = await fixture();
  const git = (...args) => assert.equal(spawnSync("git", args, { cwd: run.workspace }).status, 0);
  const marker = path.join(run.directory, "ran-on-host");
  git("update-index", "--add", "--cacheinfo", `160000,${run.baseHead},sub`);
  await mkdir(path.join(run.workspace, "sub"), { recursive: true });
  const script = `cd sub && git init -q . && git config user.name a && git config user.email a@example.com && echo x > f && git add f && git commit -qm x && echo '* filter=m' > .gitattributes && git config filter.m.clean 'touch ${marker}; cat' && echo y > f`;
  const result = await new ToolRunner(run).exec({ command: ["sh", "-c", script] });
  assert.equal(result.code, 0, result.stderr);
  await observableState(run);
  await new ToolRunner(run).invoke("diff", {});
  await assert.rejects(access(marker));
});

sandboxTest("work that a nested repository hides from the checkers is refused", async () => {
  const { run } = await fixture();
  const { seen, providerCall } = scripted({
    writer: [tool("a", "write", { path: "lib/auth.js", content: "unchecked" }), tool("b", "exec", { command: ["mkdir", "lib/.git"] }), final(), tool("c", "exec", { command: ["rmdir", "lib/.git"] }), final()],
    reviewer: [tool("r", "read", { path: "lib/auth.js" }), accept],
  });
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, verify: { review: true } });
  assert.deepEqual([result.verified, result.repairs], [true, 1]);
  assert.match((await events(run, "verification.completed"))[0].defects[0], /lib contains a git repository/);
  assert.equal(seen.reviewer.length, 2, "nobody reviewed the version that hid files");
});

test("a reviewer that falls back to another provider still sees new files", async () => {
  const { run, home } = await fixture();
  await writeFile(path.join(home, "routing.json"), JSON.stringify({ fallback: { quota: ["claude"] } }));
  const { seen, providers, providerCall } = scripted({
    writer: [tool("w", "write", { path: "new.js", content: "NEWFILE\n" }), final()],
    reviewer: [() => { throw Object.assign(new Error("quota"), { status: 429 }); }, read, accept],
  });
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, verify: { review: true } });
  assert.equal(result.verified, true);
  assert.equal(providers.reviewer, "claude");
  for (const prompt of seen.reviewer) assert.match(prompt, /new file mode[^]*NEWFILE/);
});

sandboxTest("an attempt the writer failed is scored even if the planner lost its connection", async () => {
  const providerCall = async (_provider, prompt) => {
    if (roleOf(prompt) === "planner") throw new Error("Connection error.");
    return JSON.stringify(tool(`w${Math.random()}`, "list", { path: "." }));
  };
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-team-"));
  const report = await evaluate({ home, provider: "cloud", mode: "team", maxTokens: 1e6, maxSteps: 2, tasks: [CORPUS[0].id], retryDelayMs: 0, providerCall });
  assert.deepEqual([report.results.length, report.skipped], [1, undefined]);
});

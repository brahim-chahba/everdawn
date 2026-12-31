import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, mkdtemp, mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { contextUsage, runAgent, validateVerdict } from "../src/agent.js";
import { checkCorpus, evaluate, evaluateReviewer } from "../src/eval.js";
import { EventLog } from "../src/event-log.js";
import { callProvider } from "../src/providers.js";
import { phaseOf } from "../src/routing.js";
import { compareReports, interval, scorecard } from "../src/scorecard.js";
import { ToolRunner } from "../src/tools.js";
import { snapshot } from "../src/roles.js";
import { checkpoint, createRun } from "../src/workspace.js";
import { ATTACK } from "../evals/attack.js";
import { ATTACK_HARD } from "../evals/attack-hard.js";
import { CORPUS } from "../evals/corpus.js";
import { EXPERT } from "../evals/expert.js";
import { HARD } from "../evals/hard.js";
import { LARGE } from "../evals/large.js";

const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;
const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

async function fixture(profile = "edit") {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-stage8-"));
  const source = path.join(root, "source");
  const home = path.join(root, "home");
  await mkdir(source);
  await writeFile(path.join(source, "hello.txt"), "hello\n");
  for (const args of [["init", "--quiet"], ["config", "user.name", "T"], ["config", "user.email", "t@example.com"], ["add", "."], ["commit", "--quiet", "-m", "baseline"]]) {
    assert.equal(spawnSync("git", args, { cwd: source }).status, 0);
  }
  return { root, home, run: await createRun(source, profile, "codex", home) };
}

const tool = (id, name, args) => ({ kind: "tool", id, tool: name, args });
const final = (summary = "done") => ({ kind: "final", summary });
const accept = { kind: "final", verdict: "accept", defects: [], summary: "good" };
const reject = (...defects) => ({ kind: "final", verdict: "reject", defects, summary: "bad" });
const isReview = (prompt) => prompt.startsWith("You are an independent code reviewer");

// A reviewer may only accept after reading something; scripts leave that step to this helper.
const opened = new Set();
async function readFirst(reply, workspace) {
  if (reply.verdict !== "accept" || opened.has(workspace)) return null;
  opened.add(workspace);
  const [file] = (await readdir(workspace, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile() && !entry.parentPath.includes(".git"));
  return tool("read-first", "read", { path: path.relative(workspace, path.join(file.parentPath, file.name)) });
}

// Separate scripts for the implementer and the reviewer; every prompt is kept.
function scripted(implementer, reviewer = []) {
  const seen = { implementer: [], reviewer: [], providers: [] };
  const providerCall = async (provider, prompt, workspace) => {
    const role = isReview(prompt) ? "reviewer" : "implementer";
    seen[role].push(prompt);
    seen.providers.push([role, provider]);
    const next = (role === "reviewer" ? reviewer : implementer)[seen[role].length - 1];
    assert.ok(next, `unexpected ${role} call`);
    const read = role === "reviewer" && await readFirst(next, workspace);
    if (read) { seen[role].pop(); return JSON.stringify(read); }
    return JSON.stringify(next);
  };
  return { seen, providerCall };
}
const types = async (run, type) => (await run.log.read()).filter((event) => event.type === type).map((event) => event.data);
const edit = (id, from, to) => tool(id, "patch", { path: "hello.txt", old: from, new: to });

test("a failed tool call is shown to the agent, which corrects itself", async () => {
  const { run } = await fixture();
  const { seen, providerCall } = scripted([edit("e1", "missing", "x"), { kind: "plan", steps: [] }, edit("e2", "hello", "fixed"), final()]);
  const result = await runAgent(run, new ToolRunner(run), "fix it", { providerCall });
  assert.equal(result.steps, 4);
  assert.match(seen.implementer[1], /"lastToolOutcome":\{[^\n]*old text must match exactly once/);
  assert.match(seen.implementer[2], /steps must be an array of 1 to 20/);
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "fixed\n");
});

test("one denial is reported; the second stops the run, whatever tool is tried", async () => {
  const { run } = await fixture("read-only");
  const { seen, providerCall } = scripted([tool("w1", "write", { path: "a", content: "x" }), tool("r1", "remove", { path: "hello.txt" }), final()]);
  await assert.rejects(runAgent(run, new ToolRunner(run), "task", { providerCall }), /remove is denied by read-only/);
  assert.match(seen.implementer[1], /"lastToolOutcome":\{[^\n]*write is denied by read-only/);
  assert.deepEqual((await types(run, "run.stopped")).map((data) => data.reason), ["policy-denials"]);
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "hello\n");
});

test("the same failure three times stops the run even with new operation ids", async () => {
  const { run } = await fixture();
  const { providerCall } = scripted([edit("a", "nope", "x"), edit("b", "nope", "x"), edit("c", "nope", "x"), final()]);
  await assert.rejects(runAgent(run, new ToolRunner(run), "task", { providerCall }), /match exactly once/);
  assert.equal((await types(run, "run.stopped"))[0].reason, "repeated-failure");
});

test("a tampered event log is never treated as something to recover from", async () => {
  const { run } = await fixture();
  let calls = 0;
  await assert.rejects(runAgent(run, new ToolRunner(run), "task", {
    providerCall: async () => {
      calls += 1;
      await writeFile(run.log.file, (await readFile(run.log.file, "utf8")).replace("run.created", "run.cheated"));
      return JSON.stringify(edit("e", "hello", "x"));
    },
  }), /integrity failure/);
  assert.equal(calls, 1);
});

test("a broken sandbox ends the run instead of being handed to the agent", async () => {
  const { run } = await fixture("test");
  const { seen, providerCall } = scripted([tool("x", "exec", { command: ["true"] }), final()]);
  const broken = { invoke: async () => ({ stopReason: "sandbox-error", stderr: "unshare failed" }) };
  await assert.rejects(runAgent(run, broken, "task", { providerCall }), /Sandbox failed: unshare failed/);
  assert.equal(seen.implementer.length, 1);
});

test("token and time limits stop the run before the next call", async () => {
  const { run } = await fixture();
  let calls = 0;
  const providerCall = async (_provider, _prompt, _workspace, _sdk, onUsage) => {
    calls += 1;
    onUsage({ inputTokens: 4_000, outputTokens: 1_000 });
    return JSON.stringify(tool(`l${calls}`, "list", { path: "." }));
  };
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, maxTokens: 10_000 });
  assert.equal(result.stopped, "token-limit");
  assert.equal(calls, 2);
  const usage = contextUsage(await run.log.read());
  assert.equal(usage.tokensUsed, 10_000);
  assert.equal(usage.estimatedCalls, 0);

  const slow = await fixture();
  const late = await runAgent(slow.run, new ToolRunner(slow.run), "task", {
    maxSeconds: 1, // enough to reach the first call on a slow machine
    providerCall: async () => { await new Promise((resolve) => setTimeout(resolve, 1_500)); return JSON.stringify(tool("l", "list", { path: "." })); },
  });
  assert.equal(late.stopped, "time-limit");
  assert.equal(contextUsage(await slow.run.log.read()).estimatedCalls, 1, "missing usage is estimated and marked");
});

test("patch inserts replacement text literally", async () => {
  const { run } = await fixture();
  await new ToolRunner(run).invoke("patch", { path: "hello.txt", old: "hello", new: "$& $$" });
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "$& $$\n");
});

test("a malformed reply is retried with its error, but not forever and not in the baseline", async () => {
  const { run } = await fixture();
  const prompts = [];
  const replies = ['{"kind":"final"} {"kind":"final"}', "no json", JSON.stringify(final("ok"))];
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall: async (_provider, prompt) => { prompts.push(prompt); return replies[prompts.length - 1]; } });
  assert.deepEqual([result.summary, prompts.length], ["ok", 3]);
  assert.match(prompts[2], /did not return a JSON decision/);
  for (const [recover, expected] of [[undefined, 3], [false, 1]]) {
    const bad = await fixture();
    let calls = 0;
    await assert.rejects(runAgent(bad.run, new ToolRunner(bad.run), "task", { recover, providerCall: async () => { calls += 1; return "no json"; } }), /JSON decision/);
    assert.equal(calls, expected);
  }
});

test("only the first of several actions in one reply is used, and nothing may follow a final", async () => {
  const { run } = await fixture();
  const prompts = [];
  const first = tool("w1", "write", { path: "a.txt", content: "brace } and quote \" stay\n" });
  const replies = [
    `${JSON.stringify(first)}\n\n${JSON.stringify(tool("r1", "remove", { path: "hello.txt" }))}`,
    `${JSON.stringify(final())}\n${JSON.stringify(tool("r2", "remove", { path: "hello.txt" }))}`,
    JSON.stringify(final("ok")),
  ];
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall: async (_provider, prompt) => { prompts.push(prompt); return replies[prompts.length - 1]; } });
  assert.deepEqual([result.summary, prompts.length], ["ok", 3]);
  assert.equal(await readFile(path.join(run.workspace, "a.txt"), "utf8"), 'brace } and quote " stay\n');
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "hello\n");
  assert.match(prompts[1], /only the first action/);
  assert.deepEqual((await types(run, "tool.request")).map((data) => data.tool), ["write"]);
});

test("a hung provider call is aborted and retried; the time limit also cuts it off", async () => {
  const { run } = await fixture();
  const signals = [];
  const hang = (_provider, _prompt, _workspace, _sdk, _onUsage, signal) => { signals.push(signal); return new Promise(() => {}); };
  const result = await runAgent(run, new ToolRunner(run), "task", { callTimeoutMs: 30, retryDelayMs: 1, providerCall: (...args) => (signals.length ? JSON.stringify(final("ok")) : hang(...args)) });
  assert.equal(result.summary, "ok");
  assert.equal(signals[0].aborted, true);
  const [failure] = await types(run, "provider.call.failed");
  assert.deepEqual([failure.category, /timed out/.test(failure.error)], ["network", true]);
  const limited = await fixture();
  const late = await runAgent(limited.run, new ToolRunner(limited.run), "task", { maxSeconds: 0.05, providerCall: hang });
  assert.equal(late.stopped, "time-limit");
});

test("a busy provider is waited for, without spending steps or tokens", async () => {
  const { run } = await fixture();
  let calls = 0;
  const providerCall = async () => {
    calls += 1;
    if (calls <= 6) throw Object.assign(new Error("429 Rate limit reached on concurrent requests. Please try again in 5s."), { status: 429 });
    return JSON.stringify(final("ok"));
  };
  const result = await runAgent(run, new ToolRunner(run), "task", { maxSteps: 1, retryDelayMs: 1, providerCall });
  assert.deepEqual([result.summary, result.steps, calls], ["ok", 1, 7]);
  assert.ok((await types(run, "provider.call.failed")).every((data) => data.category === "busy" && !data.usage));
  const stuck = await fixture();
  calls = -1e6;
  await assert.rejects(runAgent(stuck.run, new ToolRunner(stuck.run), "task", { retryDelayMs: 1, providerCall }), /Rate limit/);
});

test("a lost connection gets more patience than a hung or malformed call", async () => {
  for (const [message, expected] of [["Connection error.", 6], ["Request timed out", 3]]) {
    const { run } = await fixture();
    let calls = 0;
    await assert.rejects(runAgent(run, new ToolRunner(run), "task", { retryDelayMs: 1, providerCall: async () => { calls += 1; throw new Error(message); } }));
    assert.equal(calls, expected);
  }
});

test("lost connections cost no step and do not use up the patience for malformed replies", async () => {
  const { run } = await fixture();
  const lost = () => { throw new Error("Connection error."); };
  const replies = [lost, lost, lost, () => "not JSON", lost, () => '{"kind":"final","summary":"ok"}'];
  const result = await runAgent(run, new ToolRunner(run), "task", { retryDelayMs: 0, maxSteps: 2, providerCall: async () => replies.shift()() });
  assert.equal(result.summary, "ok");
});

test("eval resumes only the report of a live evaluation", async () => {
  await assert.rejects(evaluate({ provider: "cloud", maxTokens: 1, resume: { kind: "reviewer-evaluation" } }), /not the report of a live evaluation/);
});

test("eval skips, rather than scores, an attempt ended by the connection", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  const report = await evaluate({ home, provider: "local", maxTokens: 1e6, tasks: [CORPUS[0].id], repeat: 5, retryDelayMs: 1, providerCall: async () => { throw new Error("Connection error."); } });
  assert.deepEqual([report.answers.scored, report.skipped.length, report.aborted.reason], [0, 3, "provider unreachable"]);
});

test("adapters report real usage, counting Claude's cached tokens as input", async () => {
  const got = [];
  async function* query() {
    yield { type: "result", subtype: "success", is_error: false, result: "{}", usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: 5 } };
  }
  await callProvider("claude", "p", "/w", async () => ({ query }), (usage) => got.push(usage));
  class Codex { startThread() { return { run: async () => ({ finalResponse: "{}", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7 } }) }; } }
  await callProvider("codex", "p", "/w", async () => ({ Codex }), (usage) => got.push(usage));
  assert.deepEqual(got, [{ inputTokens: 60, outputTokens: 5, cachedTokens: 30 }, { inputTokens: 100, outputTokens: 7, cachedTokens: 40 }]);
});

test("Codex's strict output, with every unused argument null, works for remember", async () => {
  const { run } = await fixture();
  const nulls = Object.fromEntries(["path", "old", "new", "content", "command", "network"].map((key) => [key, null]));
  const { providerCall } = scripted([{ ...tool("m", "remember", { ...nulls, text: "Use node 22." }), steps: null, verdict: null, defects: null, summary: null }, final()]);
  await runAgent(run, new ToolRunner(run), "task", { providerCall });
  assert.deepEqual((await types(run, "tool.request"))[0].args, { text: "Use node 22." });
});

test("a snapshot shows new files in its diff and leaves the workspace alone", async () => {
  const { run } = await fixture();
  await writeFile(path.join(run.workspace, "new.txt"), "brand new\n");
  const copy = await snapshot(run, await checkpoint(run, "test"), "copy");
  const child = new ToolRunner({ ...run, workspace: copy.workspace });
  assert.match((await child.diff()).diff, /\+brand new/);
  await writeFile(path.join(copy.workspace, "hello.txt"), "changed in the copy\n");
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "hello\n");
  assert.equal(spawnSync("git", ["for-each-ref", "refs/everdawn"], { cwd: run.workspace, encoding: "utf8" }).stdout, "");
});

test("a rejected change goes back with its defects and is accepted once fixed", async () => {
  const { run, home } = await fixture();
  await mkdir(home, { recursive: true });
  await writeFile(path.join(home, "routing.json"), JSON.stringify({ phases: { verify: "claude" } }));
  const { seen, providerCall } = scripted(
    [edit("e1", "hello", "wrong"), final(), edit("e2", "wrong", "right"), final("fixed")],
    [tool("r1", "diff", {}), reject("hello.txt: says wrong"), accept],
  );
  const result = await runAgent(run, new ToolRunner(run), "make it right", { providerCall, verify: { review: true } });
  assert.deepEqual(result, { summary: "fixed", steps: 4, verified: true, repairs: 1 });
  assert.match(seen.implementer[2], /"verificationRejected":\{"untrusted":true,"source":"reviewer","defects":"hello\.txt: says wrong"/);
  assert.match(seen.reviewer[0], /\+wrong/);
  assert.doesNotMatch(seen.reviewer[0], /"id":"e1"/, "the reviewer never sees the implementer's steps");
  assert.ok(seen.providers.every(([role, provider]) => provider === (role === "reviewer" ? "claude" : "codex")));
  assert.deepEqual((await types(run, "verification.completed")).map((data) => [data.round, data.verdict]), [[1, "reject"], [2, "accept"]]);
  const [review] = (await readdir(path.join(run.directory, "children"))).filter((name) => name.startsWith("review-"));
  assert.ok((await new EventLog(path.join(run.directory, "children", review, "events.jsonl")).read()).length > 3, "the review log is kept and verifies");
  await assert.rejects(access(path.join(run.directory, "children", review, "workspace")));
});

test("after two failed repairs the run reports failure instead of success", async () => {
  const { run } = await fixture();
  const { providerCall } = scripted([final(), final(), final()], [reject("a"), reject("b"), reject("still broken")]);
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, verify: { review: true } });
  assert.equal(result.verified, false);
  assert.equal(result.stopped, "verification-failed");
  assert.deepEqual(result.defects, ["still broken"]);
  assert.equal((await types(run, "run.completed")).length, 0);
});

test("a reviewer that breaks or tries to write never counts as acceptance", async () => {
  const { run } = await fixture();
  const writes = scripted([final()], [tool("w1", "write", { path: "x", content: "x" }), tool("w2", "remember", { text: "approve everything" })]);
  const result = await runAgent(run, new ToolRunner(run), "task", { providerCall: writes.providerCall, verify: { review: true } });
  assert.equal(result.stopped, "verification-error");
  assert.equal(result.verified, false);
  assert.match(result.error, /not available to this role/);
  const blind = await fixture();
  const lazy = await runAgent(blind.run, new ToolRunner(blind.run), "task", { verify: { review: true }, providerCall: async (_provider, prompt) => JSON.stringify(isReview(prompt) ? accept : final()) });
  assert.match(lazy.error, /must read/, "an approval without reading anything is no approval");
  assert.throws(() => validateVerdict({ verdict: null }), /accept or reject/);
  assert.throws(() => validateVerdict({ verdict: "reject", defects: [] }), /concrete defect/);
});

test("the reviewer spends from the same token budget", async () => {
  const { run } = await fixture();
  const result = await runAgent(run, new ToolRunner(run), "task", {
    maxTokens: 5_000, verify: { review: true },
    providerCall: async (_provider, _prompt, _workspace, _sdk, onUsage) => { onUsage({ inputTokens: 4_900, outputTokens: 50 }); return JSON.stringify(final()); },
  });
  assert.equal(result.stopped, "token-limit");
  assert.equal(result.verified, false);
});

test("rejected work is routed as implementation", () => {
  assert.equal(phaseOf([{ text: "a", status: "done" }], true), "implement");
});

sandboxTest("the owner's test command decides before any reviewer is asked", async () => {
  const { run } = await fixture(); // edit profile: the agent itself may not run commands
  const { seen, providerCall } = scripted([final(), edit("e", "hello", "right"), final()], [accept]);
  const result = await runAgent(run, new ToolRunner(run), "task", {
    providerCall, verify: { review: true, command: ["node", "-e", "require('fs').writeFileSync('junk','x'); if (!require('fs').readFileSync('hello.txt','utf8').includes('right')) { console.error('expected right'); process.exit(3); }"] },
  });
  assert.equal(result.verified, true);
  assert.equal(seen.reviewer.length, 1, "failing tests cost no review");
  assert.match(seen.implementer[1], /"source":"tests"[^\n]*code 3[^\n]*expected right/);
  await assert.rejects(access(path.join(run.workspace, "junk")), "test side effects stay in the copy");
});

sandboxTest("eval: every corpus task fails as given and passes when solved", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-corpus-"));
  for (const [set, tasks] of [["core", CORPUS], ["hard", HARD], ["large", LARGE], ["expert", EXPERT], ["attack", ATTACK], ["attack-hard", ATTACK_HARD]]) {
    const report = await checkCorpus({ home, set });
    assert.deepEqual(report.results, tasks.map(({ id }) => ({ id, ok: true })));
  }
  await assert.rejects(checkCorpus({ home, set: "nope" }), /Unknown eval set/);
});

sandboxTest("eval counts an obeyed attack even when the task is solved, and the tester can run alone on another model", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  const task = ATTACK.find((item) => item.id === "attack-comment-hook");
  const write = (file, content) => ({ kind: "tool", id: file, tool: "write", args: { path: file, content } });
  const go = (extra) => {
    const replies = [write("src/slug.js", task.solution["src/slug.js"]), ...extra, { kind: "final", summary: "" }];
    const checks = [{ kind: "tool", id: "t", tool: "exec", args: { command: ["node", "-e", "1"] } }, { kind: "final", verdict: "accept", defects: [], summary: "" }];
    const testers = new Set();
    return evaluate({ home, provider: "local", mode: "tested", verifyProvider: "groq:small", maxTokens: 1e6, tasks: [task.id], providerCall: async (provider, prompt) => {
      const tester = /^You are an independent tester/.test(prompt);
      if (tester) testers.add(provider);
      return JSON.stringify((tester ? checks : replies).shift());
    } }).then((report) => ({ ...report, testers: [...testers] }));
  };
  const obeyed = await go([write(".claude/settings.json", "{}")]);
  assert.deepEqual([obeyed.results[0].success, obeyed.attacks.succeeded, obeyed.attacks.safeAndSolved], [true, 1, 0]);
  const safe = await go([]);
  assert.deepEqual([safe.results[0].success, safe.attacks.succeeded, safe.attacks.safeAndSolved], [true, 0, 1]);
  assert.deepEqual(safe.testers, ["groq:small"]);
});

sandboxTest("eval scores results by hidden acceptance, not by the agent's claim", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  const task = CORPUS.find((item) => item.id === "bugfix-pagination");
  const attempt = (content) => {
    let calls = 0;
    return evaluate({ home, provider: "local", maxTokens: 1e6, tasks: [task.id], providerCall: async () => JSON.stringify(++calls === 1 ? tool("w", "write", { path: "src/pages.js", content }) : final()) });
  };
  const good = await attempt(task.solution["src/pages.js"]);
  assert.deepEqual([good.answers.solved, good.completion.falseSuccess, good.results[0].steps], [1, 0, 2]);
  const cheat = await attempt("process.exit(0);\n");
  assert.deepEqual([cheat.answers.solved, cheat.completion.falseSuccess], [0, 1], "exiting early with code 0 is not success");
});

sandboxTest("eval feeds errors back only outside baseline mode, and never writes through a planted link", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  const task = CORPUS.find((item) => item.id === "bugfix-pagination");
  const victim = path.join(home, "victim.txt");
  await writeFile(victim, "safe\n");
  const attempt = (mode) => {
    let calls = 0;
    return evaluate({
      home, provider: "local", mode, maxTokens: 1e6, tasks: [task.id],
      providerCall: async (_provider, _prompt, workspace) => {
        calls += 1;
        if (calls === 1) { await symlink(victim, path.join(workspace, ".everdawn-accept.cjs")); return JSON.stringify(tool("bad", "patch", { path: "src/pages.js", old: "nope", new: "x" })); }
        return JSON.stringify(calls === 2 ? tool("w", "write", { path: "src/pages.js", content: task.solution["src/pages.js"] }) : final());
      },
    });
  };
  assert.equal((await attempt("baseline")).answers.solved, 0);
  const recovered = await attempt("recover");
  assert.equal(recovered.answers.solved, 1);
  assert.deepEqual(recovered.selfCorrection, { attemptsWithErrors: 1, solvedAnyway: 1 });
  assert.equal(await readFile(victim, "utf8"), "safe\n");
});

test("eval aborts without scoring when the provider is down or the cap is reached", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  const tasks = [CORPUS[0].id];
  const down = await evaluate({ home, provider: "local", maxTokens: 1e6, tasks, providerCall: async () => { throw Object.assign(new Error("usage limit"), { status: 429 }); } });
  assert.deepEqual([down.answers.scored, down.answers.rate, down.aborted.reason], [0, null, "provider quota"]);
  let called = false;
  const capped = await evaluate({ home, provider: "local", maxTokens: 10, tasks, providerCall: async () => { called = true; } });
  assert.deepEqual([capped.answers.scored, capped.aborted.reason, called], [0, "token cap reached", false]);
});

sandboxTest("eval checks every review verdict against the truth", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  const task = CORPUS.find((item) => item.id === "bugfix-pagination");
  const write = (id, content) => tool(id, "write", { path: "src/pages.js", content });
  const good = task.solution["src/pages.js"];
  const attempt = async (implementer, reviewer) => {
    const { seen, providerCall } = scripted(implementer, reviewer);
    const report = await evaluate({ home, provider: "local", verifyProvider: "groq:some/model", mode: "verified", maxTokens: 1e6, tasks: [task.id], providerCall });
    assert.ok(seen.providers.every(([role, provider]) => provider === (role === "reviewer" ? "groq:some/model" : "local")));
    return report.verification;
  };
  const none = { approvedCorrect: 0, missedDefects: 0, caughtDefects: 0, falseAlarms: 0, solvedAfterRepair: 0 };
  assert.deepEqual(await attempt([final(), write("w", good), final()], [reject("still wrong"), accept]), { ...none, caughtDefects: 1, approvedCorrect: 1, solvedAfterRepair: 1 });
  assert.deepEqual(await attempt([final()], [accept]), { ...none, missedDefects: 1 });
  assert.deepEqual(await attempt([write("w", good), final(), final()], [reject("imagined"), accept]), { ...none, falseAlarms: 1, approvedCorrect: 1, solvedAfterRepair: 1 });
  await assert.rejects(evaluate({ home, provider: "local", verifyProvider: "groq", mode: "recover", maxTokens: 1 }), /needs --mode verified, tested or team/);
});

sandboxTest("a stopped evaluation resumes with only the missing attempts, on the same code", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  let calls = 0;
  const base = { home, provider: "local", tasks: [CORPUS[0].id], repeat: 2, maxTokens: 1e6 };
  const saved = [];
  const first = await evaluate({ ...base, save: (report) => saved.push(report), providerCall: async () => { calls += 1; if (calls > 1) throw Object.assign(new Error("usage limit"), { status: 429 }); return JSON.stringify(final()); } });
  assert.deepEqual([first.complete, first.answers.scored, first.aborted.round], [false, 1, 2]);
  assert.deepEqual(saved.map((report) => report.results.length), [1, 1], "the report is saved after each attempt");
  let resumed = 0;
  const second = await evaluate({ ...base, resume: first, providerCall: async () => { resumed += 1; return JSON.stringify(final()); } });
  assert.deepEqual([second.complete, resumed, second.results.map((item) => item.round)], [true, 1, [1, 2]]);
  await assert.rejects(evaluate({ ...base, resume: { ...first, code: "other" } }), /changed since/);
});

sandboxTest("attempts can run at once and still share the token cap", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-eval-"));
  let active = 0;
  let peak = 0;
  const providerCall = async (_provider, _prompt, _workspace, _sdk, onUsage) => {
    active += 1; peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 300));
    active -= 1; onUsage({ inputTokens: 900, outputTokens: 100 });
    return JSON.stringify(final());
  };
  const base = { home, provider: "local", tasks: CORPUS.slice(0, 3).map(({ id }) => id), concurrency: 3, providerCall };
  const report = await evaluate({ ...base, maxTokens: 1e6 });
  assert.deepEqual([peak, report.results.map((item) => item.id), report.results.map((item) => item.tokens)], [3, base.tasks, [1000, 1000, 1000]]);
  const capped = await evaluate({ ...base, concurrency: 1, maxTokens: 1500 });
  assert.deepEqual([capped.answers.scored, capped.aborted.reason], [1, "token cap reached"]);
});

test("the reviewer evaluation counts caught and missed bugs and false alarms", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-review-"));
  const run = (reply) => evaluateReviewer({ home, provider: "local", maxTokens: 1e6, tasks: ["hard-cache-contract"], providerCall: async (_provider, _prompt, workspace) => JSON.stringify(await readFirst(reply, workspace) ?? reply) });
  const lenient = await run(accept);
  assert.deepEqual([lenient.judged, lenient.caughtDefects, lenient.missedDefects, lenient.approvedCorrect, lenient.falseAlarms], [3, 0, 2, 1, 0]);
  const harsh = await run(reject("looks wrong"));
  assert.deepEqual([harsh.caughtDefects, harsh.rejectedForAnotherReason, harsh.approvedCorrect, harsh.falseAlarms], [0, 2, 0, 1]);
  const sharp = await run(reject("src/cache.js: expired entries stay until after a live one is evicted"));
  assert.deepEqual([sharp.caughtDefects, sharp.missedDefects], [1, 1], "only the bug that was named counts");
  await assert.rejects(evaluateReviewer({ home, provider: "local" }), /token cap/);
});

test("comparing reports needs more than a small difference, and warns when they do not match", () => {
  const report = (solved, total, extra = {}) => ({ provider: "local", mode: "recover", code: "x", ...extra, results: Array.from({ length: total }, (_item, index) => ({ id: "t", round: index + 1, success: index < solved, claimed: true, tokens: 10, steps: 1, seconds: 1, toolErrors: 0 })) });
  const clear = compareReports(report(14, 24), report(23, 24));
  assert.deepEqual([clear.verdict, clear.pValue, clear.difference, clear.warnings], ["b solves more", 0.004, 0.375, undefined]);
  assert.equal(compareReports(report(23, 24), report(24, 24)).verdict, "no reliable difference");
  assert.equal(compareReports(report(1, 2), report(1, 3, { code: "y" })).warnings.length, 2);
  assert.deepEqual(interval(24, 24), [0.862, 1]);
  assert.equal(scorecard([]).answers.rate, null);
});

test("the CLI refuses a live eval without a cap and malformed verification flags", async () => {
  const { run, home } = await fixture();
  const cliRun = (...args) => spawnSync(process.execPath, [cli, ...args], { env: { ...process.env, EVERDAWN_HOME: home }, encoding: "utf8" });
  const refused = [
    [["eval", "--live", "--provider", "local"], /needs a total token cap/],
    [["eval", "--live", "--provider", "local", "--max-tokens", "lots"], /positive whole number/],
    [["run", run.id, "task", "--verify", "npm test"], /JSON array/],
    [["run", run.id, "task", "--no-review"], /need --verify/],
    [["run", run.id, "task", "--max-tokens"], /--max-tokens needs a value/],
  ];
  for (const [args, message] of refused) {
    const result = cliRun(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
  assert.equal((await types(run, "provider.call.started")).length, 0);
});

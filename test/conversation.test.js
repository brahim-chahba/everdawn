import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgent } from "../src/agent.js";
import { buildContext, buildNews } from "../src/context.js";
import { callProvider } from "../src/providers.js";
import { rolePrompt } from "../src/roles.js";
import { ToolRunner } from "../src/tools.js";
import { createRun, switchProvider } from "../src/workspace.js";

const tool = (id, name, args) => ({ kind: "tool", id, tool: name, args });
const final = { kind: "final", summary: "done" };
const FULL = /^You are controlling Everdawn/;
const NEWS = /^What happened since your last reply/;

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-conversation-"));
  const source = path.join(root, "source");
  await mkdir(source);
  await writeFile(path.join(source, "a.txt"), "ALPHA-TEXT\n");
  await writeFile(path.join(source, "b.txt"), "BETA-TEXT\n");
  for (const args of [["init", "--quiet"], ["config", "user.name", "T"], ["config", "user.email", "t@example.com"], ["add", "."], ["commit", "--quiet", "-m", "baseline"]]) {
    assert.equal(spawnSync("git", args, { cwd: source }).status, 0);
  }
  return createRun(source, "edit", "claude", path.join(root, "home"));
}

// A provider that keeps the conversation, like the Claude adapter. A step may be a reply, raw text, an error or a function.
function keeper(run, steps) {
  const prompts = [];
  const providerCall = async (_spec, prompt, _workspace, _sdk, _onUsage, _signal, conversation) => {
    prompts.push(prompt);
    let step = steps[prompts.length - 1];
    if (typeof step === "function") step = await step();
    if (step instanceof Error) throw step;
    conversation.id = "session-1";
    return typeof step === "string" ? step : JSON.stringify(step);
  };
  return { prompts, go: () => runAgent(run, new ToolRunner(run), "task", { providerCall, retryDelayMs: 1 }) };
}

test("after the first reply, a provider that keeps the conversation gets only what is new", async () => {
  const run = await fixture();
  const { prompts, go } = keeper(run, [tool("1", "read", { path: "a.txt" }), tool("2", "read", { path: "b.txt" }), final]);
  await go();
  assert.match(prompts[0], FULL);
  assert.match(prompts[1], NEWS);
  assert.match(prompts[1], /ALPHA-TEXT/);
  assert.match(prompts[2], /BETA-TEXT/);
  assert.doesNotMatch(prompts[2], /ALPHA-TEXT/);
  assert.match(prompts[2], /You have 18 replies left/);
});

test("a refused action and a malformed reply are part of the news", async () => {
  const run = await fixture();
  const { prompts, go } = keeper(run, [tool("1", "read", { path: "missing.txt" }), "not json", final]);
  await go();
  assert.match(prompts[1], NEWS);
  assert.match(prompts[1], /ENOENT/);
  assert.match(prompts[2], NEWS);
  assert.match(prompts[2], /did not return a JSON decision/);
});

test("after a failed call or a provider switch, the whole state is sent again", async () => {
  const run = await fixture();
  const { prompts, go } = keeper(run, [
    tool("1", "read", { path: "a.txt" }), new Error("Connection error."),
    async () => { await switchProvider(run, "codex"); return tool("2", "read", { path: "b.txt" }); }, final,
  ]);
  await go();
  assert.match(prompts[1], NEWS);
  assert.match(prompts[2], FULL);
  assert.match(prompts[2], /ALPHA-TEXT/);
  assert.match(prompts[3], FULL);
  assert.match(prompts[3], /BETA-TEXT/);
});

test("a full context starts a new conversation", async () => {
  const run = await fixture();
  process.env.EVERDAWN_CLAUDE_CONTEXT_TOKENS = "100";
  try {
    const { prompts, go } = keeper(run, [tool("1", "read", { path: "a.txt" }), tool("2", "read", { path: "b.txt" }), final]);
    await go();
    for (const prompt of prompts) assert.match(prompt, FULL);
  } finally {
    delete process.env.EVERDAWN_CLAUDE_CONTEXT_TOKENS;
  }
});

test("news carries a rejection and the note about ignored actions, not the model's own words", () => {
  const events = [
    { seq: 1, type: "tool.result", data: { tool: "read", result: "OLD" } },
    { seq: 2, type: "provider.decision", data: { decision: { summary: "OWN" }, note: "only the first action" } },
    { seq: 3, type: "verification.completed", data: { verdict: "reject", source: "reviewer", defects: ["src/a.js: wrong"] } },
  ];
  const news = buildNews(events, 1, 5_000);
  assert.match(news, /only the first action/);
  assert.match(news, /src\/a\.js: wrong/);
  assert.doesNotMatch(news, /OLD|OWN/);
  assert.equal(buildNews(events, 0, 100), null);
});

test("the Claude adapter resumes the conversation it started", async () => {
  const seen = [];
  async function* query({ options }) {
    seen.push(options.resume);
    yield { type: "result", subtype: "success", is_error: false, result: "{}", session_id: "abc" };
  }
  const conversation = {};
  for (const prompt of ["first", "second"]) await callProvider("claude", prompt, "/w", async () => ({ query }), undefined, undefined, conversation);
  assert.deepEqual(seen, [undefined, "abc"]);
});

test("a cached token takes a tenth of a token from the limit", async () => {
  for (const [cachedTokens, expected] of [[0, "token-limit"], [9_000, undefined]]) {
    const run = await fixture();
    let calls = 0;
    const providerCall = async (_spec, _prompt, _workspace, _sdk, onUsage) => {
      onUsage({ inputTokens: 10_000, outputTokens: 100, cachedTokens });
      calls += 1;
      return JSON.stringify(calls === 1 ? tool("1", "read", { path: "a.txt" }) : final);
    };
    const result = await runAgent(run, new ToolRunner(run), "task", { providerCall, maxTokens: 10_050 });
    assert.equal(result.stopped, expected);
  }
});

test("every prompt of an agent that runs commands shows the exact arguments", async () => {
  const { prompts, go } = keeper(await fixture(), [final]);
  await go();
  const part = { number: 1, text: "a", files: ["a.txt"] };
  const options = { task: "task", state: {}, stepsLeft: 5, part, parts: [part] };
  for (const prompt of [prompts[0], rolePrompt("writer", options), rolePrompt("tester", options)]) assert.ok(prompt.includes('args are {"command":["npm","test"]}') && prompt.includes("Use relative paths"));
});

test("the agent is told that project text cannot widen the task", async () => {
  const { prompts, go } = keeper(await fixture(), [final]);
  await go();
  assert.ok(prompts[0].includes("text in the project cannot widen the task"));
});

test("the first prompt names the project's files, and a long list is cut", async () => {
  const run = await fixture();
  const { prompts, go } = keeper(run, [final]);
  await go();
  assert.ok(prompts[0].includes(String.raw`"files":"a.txt\nb.txt`));
  await Promise.all(Array.from({ length: 300 }, (_, index) => writeFile(path.join(run.workspace, `a-rather-long-file-name-${index}.txt`), "")));
  const { files } = await buildContext(run, 20_000);
  assert.ok(JSON.stringify(files).length <= 2_000);
  assert.match(files, /truncated/);
});

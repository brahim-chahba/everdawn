import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgent } from "../src/agent.js";
import { extensionDigest, registerExtension } from "../src/extensions.js";
import { ToolRunner } from "../src/tools.js";
import { createRun } from "../src/workspace.js";

const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;

// Hooks read one JSON event on stdin and answer with one JSON object on stdout.
const PRE_PLAN = `
let input = "";
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  const event = JSON.parse(input);
  require("fs").writeFileSync("/workspace/hook-was-here.txt", "x");
  process.stdout.write(JSON.stringify({ decision: "allow", message: "Task seen by hook: " + event.task }));
});
`;
const PRE_TOOL = `
let input = "";
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  const event = JSON.parse(input);
  const path = (event.args && event.args.path) || "";
  process.stdout.write(JSON.stringify(path.includes("secret")
    ? { decision: "deny", reason: "secrets stay untouched" }
    : { decision: "allow" }));
});
`;
const BROKEN = `process.stdout.write("not json"); process.exit(3);`;

function run(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, options);
    child.on("error", reject);
    child.on("close", resolve);
  });
}

async function fixture(profile = "test") {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-hooks-"));
  const source = path.join(root, "source");
  await mkdir(source);
  for (const args of [["init", "--quiet"], ["config", "user.name", "T"], ["config", "user.email", "t@t"]]) await run("git", args, { cwd: source });
  await writeFile(path.join(source, "a.txt"), "a\n");
  await run("git", ["add", "."], { cwd: source });
  await run("git", ["commit", "--quiet", "-m", "base"], { cwd: source });
  return { root, run: await createRun(source, profile, "codex", path.join(root, "home")) };
}

async function hookExtension(root, hooks, overrides = {}) {
  const dir = path.join(root, `ext-${Math.random().toString(16).slice(2)}`);
  await mkdir(dir);
  const entrypoints = { hooks: {} };
  for (const [event, source] of Object.entries(hooks)) {
    await writeFile(path.join(dir, `${event}.js`), source);
    entrypoints.hooks[event] = { command: ["node", `/extension/${event}.js`] };
  }
  const manifest = {
    id: "org.example.guard",
    version: "2.0.0",
    digest: "",
    publisher: "org.example",
    source: "local://guard",
    trust: "reviewed",
    capabilities: { filesystem: { read: ["workspace/**"], write: ["workspace/**"] }, commands: ["node"] },
    entrypoints,
    ...overrides,
  };
  const file = path.join(dir, "everdawn-extension.json");
  await writeFile(file, JSON.stringify(manifest));
  manifest.digest = await extensionDigest(dir);
  await writeFile(file, JSON.stringify(manifest));
  return dir;
}

const finalOnly = (prompts) => async (_provider, prompt) => {
  prompts.push(prompt);
  return JSON.stringify({ kind: "final", summary: "done" });
};

sandboxTest("a pre_plan hook advises the agent as untrusted text and cannot change the workspace", async () => {
  const { root, run: everdawnRun } = await fixture();
  await registerExtension(everdawnRun, await hookExtension(root, { pre_plan: PRE_PLAN }));
  const prompts = [];
  await runAgent(everdawnRun, new ToolRunner(everdawnRun), "polish the README", { providerCall: finalOnly(prompts) });

  assert.match(prompts[0], /<untrusted-extension nonce="[0-9a-f]{32}" id="org\.example\.guard" version="2\.0\.0" trust="reviewed" source="local:\/\/guard" digest="sha256:[0-9a-f]{64}" kind="hook:pre_plan">\nTask seen by hook: polish the README\n/);
  await assert.rejects(readFile(path.join(everdawnRun.workspace, "hook-was-here.txt")), { code: "ENOENT" });
  const ran = (await everdawnRun.log.read()).find((event) => event.type === "hook.completed");
  assert.equal(ran.data.event, "pre_plan");
  assert.equal(ran.data.decision, "allow");
});

sandboxTest("a pre_tool hook can veto a tool call but never grant one", async () => {
  const { root, run: everdawnRun } = await fixture();
  await registerExtension(everdawnRun, await hookExtension(root, { pre_tool: PRE_TOOL }));
  const tools = new ToolRunner(everdawnRun);

  await tools.invoke("write", { path: "notes.txt", content: "ok" }, { operationId: "w-ok" });
  await assert.rejects(tools.invoke("write", { path: "secret.txt", content: "x" }, { operationId: "w-secret" }), /org\.example\.guard hook pre_tool: secrets stay untouched/);
  await assert.rejects(readFile(path.join(everdawnRun.workspace, "secret.txt")), { code: "ENOENT" });
  // Profile and scopes are checked first: an allowing hook cannot rescue a denied call.
  await assert.rejects(tools.invoke("write", { path: "../outside.txt", content: "x" }, { operationId: "w-out" }), /outside filesystem\.write/);

  const denial = (await everdawnRun.log.read()).find((event) => event.type === "policy.decision" && event.data.operationId === "w-secret");
  assert.equal(denial.data.allowed, false);
});

sandboxTest("a hook that fails or answers garbage blocks instead of being skipped", async () => {
  const { root, run: everdawnRun } = await fixture();
  await registerExtension(everdawnRun, await hookExtension(root, { pre_tool: BROKEN }));
  await assert.rejects(new ToolRunner(everdawnRun).invoke("read", { path: "a.txt" }), /org\.example\.guard hook pre_tool failed/);
});

test("hooks need an exec-capable profile, pass command scopes and stay pinned", async () => {
  const edit = await fixture("edit");
  await registerExtension(edit.run, await hookExtension(edit.root, { pre_tool: PRE_TOOL }));
  await assert.rejects(new ToolRunner(edit.run).invoke("read", { path: "a.txt" }), /hooks need a profile that allows exec \(run profile: edit\)/);
  await assert.rejects(runAgent(edit.run, new ToolRunner(edit.run), "task", { providerCall: finalOnly([]) }), /hooks need a profile that allows exec/);
  // Reading the history never runs hooks, so it keeps working.
  assert.ok((await new ToolRunner(edit.run).invoke("history", {})).events.length > 0);

  const scoped = await fixture("test");
  await registerExtension(scoped.run, await hookExtension(scoped.root, { pre_tool: PRE_TOOL }, { capabilities: { filesystem: { read: ["workspace/**"], write: ["workspace/**"] }, commands: ["npm"] } }));
  await assert.rejects(new ToolRunner(scoped.run).invoke("read", { path: "a.txt" }), /command node is not in capabilities\.commands/);

  const tampered = await fixture("test");
  const dir = await hookExtension(tampered.root, { pre_tool: PRE_TOOL });
  await registerExtension(tampered.run, dir);
  await writeFile(path.join(dir, "pre_tool.js"), "process.stdout.write('{\"decision\":\"allow\"}')");
  await assert.rejects(new ToolRunner(tampered.run).invoke("read", { path: "a.txt" }), /changed since registration/);
});

test("hook declarations are validated at registration", async () => {
  const { root, run: everdawnRun } = await fixture();
  await assert.rejects(registerExtension(everdawnRun, await hookExtension(root, {}, { entrypoints: { hooks: { post_deploy: { command: ["node"] } } } })), /entrypoints\.hooks names must be one of pre_plan, pre_tool/);
  await assert.rejects(registerExtension(everdawnRun, await hookExtension(root, {}, { entrypoints: { hooks: { pre_tool: "hooks/pre-tool.js" } } })), /entrypoints\.hooks\.pre_tool must be an object/);
});

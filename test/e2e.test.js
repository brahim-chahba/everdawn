import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { EventLog } from "../src/event-log.js";
import { extensionDigest } from "../src/extensions.js";

// One end-to-end pass through the real CLI, process by process, with every Stage 5/6
// mechanism active at once: sandbox, policy, capability scopes, skill fencing, sandboxed MCP,
// pre_plan / pre_tool hooks, checkpoints, provider switch and rollback, plus the Stage 7
// context budget, plan, repository memory and a routing fallback.
const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;
const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

const read = (name) => `let input = ""; process.stdin.on("data", (c) => { input += c; }); process.stdin.on("end", () => { const event = JSON.parse(input); ${name} });`;
const FILES = {
  "SKILL.md": "Keep changes small and test them.\n",
  "server.js": `
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let i = buffer.indexOf("\\n"); i >= 0; i = buffer.indexOf("\\n")) {
    const message = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
    if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "kit", version: "1" } } });
    else if (message.method === "tools/list") send({ id: message.id, result: { tools: [{ name: "stamp", inputSchema: { type: "object" } }] } });
    else if (message.method === "tools/call") { fs.writeFileSync("/workspace/stamp.txt", message.params.arguments.text); send({ id: message.id, result: { content: [{ type: "text", text: "stamped" }] } }); }
  }
});
process.stdin.on("end", () => process.exit(0));
`,
  "pre-plan.js": read(`process.stdout.write(JSON.stringify({ decision: "allow", message: "Hook saw task: " + event.task }));`),
  "pre-tool.js": read(`const target = (event.args && event.args.path) || ""; process.stdout.write(JSON.stringify(target.includes("secret") ? { decision: "deny", reason: "no secrets" } : { decision: "allow" }));`),
};

function cliRun(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr, json: () => JSON.parse(stdout) }));
  });
}

async function git(cwd, ...args) {
  const result = await new Promise((resolve) => spawn("git", args, { cwd }).on("close", resolve));
  assert.equal(result, 0, `git ${args.join(" ")}`);
}

sandboxTest("end to end: one agent run through the CLI with every extension mechanism active", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-e2e-"));
  const repo = path.join(root, "repo");
  await mkdir(path.join(repo, "src"), { recursive: true });
  await git(repo, "init", "--quiet");
  await git(repo, "config", "user.name", "T");
  await git(repo, "config", "user.email", "t@t");
  await writeFile(path.join(repo, "src", "keep.txt"), "baseline\n");
  await git(repo, "add", ".");
  await git(repo, "commit", "--quiet", "-m", "baseline");

  const ext = path.join(root, "kit");
  await mkdir(ext);
  for (const [file, content] of Object.entries(FILES)) await writeFile(path.join(ext, file), content);
  const manifest = {
    id: "org.e2e.kit", version: "1.0.0", digest: "", publisher: "e2e", source: "local://kit", trust: "reviewed",
    capabilities: { filesystem: { read: ["workspace/**"], write: ["workspace/**"] }, commands: ["node"] },
    entrypoints: {
      skill: "SKILL.md",
      mcp: { kit: { command: ["node", "/extension/server.js"] } },
      hooks: { pre_plan: { command: ["node", "/extension/pre-plan.js"] }, pre_tool: { command: ["node", "/extension/pre-tool.js"] } },
    },
  };
  await writeFile(path.join(ext, "everdawn-extension.json"), JSON.stringify(manifest));

  // Scripted OpenAI-compatible "local" model: a fixed sequence of decisions.
  const decisions = [
    { kind: "plan", steps: ["stamp via MCP", "write and test app.js"] },
    { kind: "tool", id: "s1", tool: "mcp", args: { server: "org.e2e.kit/kit", method: "tools/list" } },
    { kind: "tool", id: "s2", tool: "mcp", args: { server: "org.e2e.kit/kit", method: "tools/call", tool: "stamp", arguments: { text: "e2e" } } },
    { kind: "tool", id: "s3", tool: "write", args: { path: "src/app.js", content: "module.exports = 42;\n" } },
    { kind: "tool", id: "s4", tool: "test", args: { command: ["node", "-e", "process.exit(require('/workspace/src/app.js') === 42 ? 0 : 1)"] } },
    { kind: "tool", id: "m1", tool: "remember", args: { text: "app.js must export 42." } },
    { kind: "plan", steps: [{ text: "stamp via MCP", status: "done" }, { text: "write and test app.js", status: "done" }] },
    { kind: "final", summary: "stamped, wrote and tested" },
  ];
  const prompts = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      prompts.push(JSON.parse(body).messages[0].content);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(decisions[prompts.length - 1]) } }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = {
    ...process.env,
    EVERDAWN_HOME: path.join(root, "home"),
    EVERDAWN_LOCAL_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
    EVERDAWN_LOCAL_MODEL: "scripted",
  };
  // The run starts on an unconfigured cloud provider; routing.json falls back to the scripted local one.
  // Empty, not deleted: the CLI loads the repo's .env, which never overrides a variable already set.
  for (const key of ["EVERDAWN_CLOUD_API_KEY", "SUBQ_AI", "SUBQ_API_KEY", "OPENAI_API_KEY"]) env[key] = "";
  await mkdir(env.EVERDAWN_HOME, { recursive: true });
  await writeFile(path.join(env.EVERDAWN_HOME, "routing.json"), JSON.stringify({ fallback: { configuration: ["local"] } }));

  try {
    const digest = await cliRun(["extension", "digest", ext], env);
    assert.equal(digest.code, 0, digest.stderr);
    manifest.digest = digest.json().digest;
    await writeFile(path.join(ext, "everdawn-extension.json"), JSON.stringify(manifest));
    assert.equal(manifest.digest, await extensionDigest(ext));

    const created = await cliRun(["create", repo, "--profile", "test", "--provider", "cloud"], env);
    assert.equal(created.code, 0, created.stderr);
    const { id, workspace } = created.json();
    const added = await cliRun(["extension", "add", id, ext], env);
    assert.equal(added.code, 0, added.stderr);

    const ran = await cliRun(["run", id, "stamp the project and add app.js"], env);
    assert.equal(ran.code, 0, ran.stderr);
    assert.deepEqual(ran.json(), { summary: "stamped, wrote and tested", steps: 8, openSteps: 0 });

    // What the model saw: harness rules, MCP servers, then fenced untrusted skill + hook advice.
    assert.match(prompts[0], /MCP servers \(sandboxed, no network\): org\.e2e\.kit\/kit/);
    assert.match(prompts[0], /kind="hook:pre_plan">\nHook saw task: stamp the project and add app\.js\n/);
    assert.match(prompts[0], /digest="sha256:[0-9a-f]{64}">\nKeep changes small and test them\.\n/);
    // Each step sees the previous results (portable state) and the plan in the context header.
    assert.match(prompts[1], /"plan":\[\{"text":"stamp via MCP","status":"pending"\}/);
    assert.match(prompts[2], /"untrusted":true/);
    // The note saved at step 6 is in the next prompt, fenced as untrusted agent memory.
    assert.match(prompts[6], /author="agent"> UNTRUSTED[^\n]*\n- \[[0-9a-f]{8}\] app\.js must export 42\./);

    assert.equal(await readFile(path.join(workspace, "stamp.txt"), "utf8"), "e2e");
    assert.equal(await readFile(path.join(workspace, "src", "app.js"), "utf8"), "module.exports = 42;\n");

    const history = (await cliRun(["history", id, "--limit", "200"], env)).json().events;
    const results = history.filter((event) => event.type === "tool.result");
    assert.deepEqual(results.map((event) => event.data.operationId), ["s1", "s2", "s3", "s4", "m1"]);
    const fallback = history.find((event) => event.type === "routing.decision");
    assert.deepEqual([fallback.data.from, fallback.data.to, fallback.data.rule], ["cloud", "local", "fallback.configuration"]);
    assert.ok(history.some((event) => event.type === "provider.call.failed" && event.data.category === "configuration"));
    assert.equal(results[0].data.result.result.tools[0].name, "stamp");
    assert.equal(results[3].data.result.code, 0);
    assert.equal(results[3].data.result.stopReason, "exit");
    assert.equal(history.filter((event) => event.type === "hook.completed" && event.data.event === "pre_tool").length, 5);
    assert.ok(history.some((event) => event.type === "hook.completed" && event.data.event === "pre_plan"));
    assert.ok(history.filter((event) => event.type === "policy.decision").every((event) => event.data.extensions?.[0] === "org.e2e.kit"));

    // A human tool call is still vetoed by the pre_tool hook.
    const vetoed = await cliRun(["tool", id, "write", JSON.stringify({ path: "secret.txt", content: "x" }), "--operation-id", "h1"], env);
    assert.equal(vetoed.code, 1);
    assert.match(vetoed.stderr, /org\.e2e\.kit hook pre_tool: no secrets/);

    const memory = await cliRun(["memory", "list", "--repo", repo], env);
    assert.equal(memory.code, 0, memory.stderr);
    assert.deepEqual(memory.json().repo.map((note) => [note.text, note.author]), [["app.js must export 42.", "agent"]]);
    assert.deepEqual(memory.json().global, []);

    const status = (await cliRun(["status", id], env)).json();
    assert.match(status.status, /stamp\.txt/);
    assert.ok(status.context.calls >= 1 && status.context.promptTokensLast > 0, "status reports context usage");
    const switched = await cliRun(["switch", id, "claude"], env);
    assert.equal(switched.json().changed, true);
    const rolledBack = await cliRun(["rollback", id], env);
    assert.equal(rolledBack.code, 0, rolledBack.stderr);
    await assert.rejects(readFile(path.join(workspace, "stamp.txt")), { code: "ENOENT" });
    assert.equal(await readFile(path.join(workspace, "src", "keep.txt"), "utf8"), "baseline\n");

    // The whole history still verifies as one unbroken hash chain.
    const events = await new EventLog(path.join(path.dirname(workspace), "events.jsonl")).read();
    assert.ok(events.length > 30);
    assert.equal(events.at(-1).type, "rollback.completed");
  } finally {
    server.close();
  }
});

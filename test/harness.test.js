import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgent } from "../src/agent.js";
import { EventLog } from "../src/event-log.js";
import { authorize } from "../src/policy.js";
import { ToolRunner } from "../src/tools.js";
import { createRun, currentProvider, observableState, rollback, switchProvider } from "../src/workspace.js";

const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;

async function command(cwd, executable, args) {
  const { spawn } = await import("node:child_process");
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr || `${executable} failed`)));
  });
}

async function fixture(profile = "edit", provider = "codex") {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-test-"));
  const source = path.join(root, "source");
  const home = path.join(root, "home");
  await mkdir(source);
  await command(source, "git", ["init", "--quiet"]);
  await command(source, "git", ["config", "user.name", "Test"]);
  await command(source, "git", ["config", "user.email", "test@example.com"]);
  await writeFile(path.join(source, "hello.txt"), "hello\n");
  await writeFile(path.join(source, "package.json"), "{\"scripts\":{\"test\":\"node -e \\\"console.log('ok')\\\"\"}}\n");
  await command(source, "git", ["add", "."]);
  await command(source, "git", ["commit", "--quiet", "-m", "baseline"]);
  return { root, source, home, run: await createRun(source, profile, provider, home) };
}

test("event log is append-only and hash chained", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-log-"));
  const file = path.join(root, "events.jsonl");
  const log = new EventLog(file);
  await log.append("one", { value: 1 });
  await log.append("two", { value: 2 });
  const events = await log.read();
  assert.equal(events.length, 2);
  assert.equal(events[1].prevHash, events[0].hash);
  await writeFile(file, (await readFile(file, "utf8")).replace('"value":1', '"value":9'));
  await assert.rejects(log.read(), /integrity failure/);
});

test("four profiles enforce edits, execution and explicit network approval", () => {
  assert.equal(authorize("read-only", "write").allowed, false);
  assert.equal(authorize("edit", "write").allowed, true);
  assert.equal(authorize("edit", "exec").allowed, false);
  assert.equal(authorize("test", "exec", { network: false }).allowed, true);
  assert.equal(authorize("test", "exec", { network: true }, { approveNetwork: true }).allowed, false);
  assert.equal(authorize("network-approved", "exec", { network: true }).allowed, false);
  assert.equal(authorize("network-approved", "exec", { network: true }, { approveNetwork: true }).allowed, true);
});

test("workspace tools edit, deduplicate, switch with checkpoint, and rollback", async () => {
  const { run } = await fixture();
  const tools = new ToolRunner(run);
  await tools.invoke("patch", { path: "hello.txt", old: "hello", new: "Everdawn" }, { operationId: "edit-1" });
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "Everdawn\n");
  const switched = await switchProvider(run, "claude");
  assert.equal(switched.changed, true);
  assert.ok(switched.checkpoint);
  assert.equal(await currentProvider(run), "claude");
  const duplicate = await tools.invoke("patch", { path: "hello.txt", old: "hello", new: "Everdawn" }, { operationId: "edit-1" });
  assert.equal(duplicate.deduplicated, true);
  await assert.rejects(
    tools.invoke("patch", { path: "hello.txt", old: "Everdawn", new: "wrong" }, { operationId: "edit-1" }),
    /Operation ID conflict/,
  );
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "Everdawn\n");
  await rollback(run);
  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "hello\n");
  assert.equal((await observableState(run)).status, "");
});

test("a second provider resumes from portable state without repeating an edit", async () => {
  const { run } = await fixture();
  const tools = new ToolRunner(run);
  let codexCalls = 0;
  await runAgent(run, tools, "rename greeting", {
    providerCall: async (provider) => {
      assert.equal(provider, "codex");
      codexCalls += 1;
      return codexCalls === 1
        ? JSON.stringify({ kind: "tool", id: "shared-edit", tool: "patch", args: { path: "hello.txt", old: "hello", new: "Everdawn" } })
        : JSON.stringify({ kind: "final", summary: "edited" });
    },
  });

  await switchProvider(run, "claude");
  let claudeCalls = 0;
  await runAgent(run, tools, "continue", {
    providerCall: async (provider, prompt) => {
      assert.equal(provider, "claude");
      assert.match(prompt, /Everdawn/);
      claudeCalls += 1;
      return claudeCalls === 1
        ? JSON.stringify({ kind: "tool", id: "shared-edit", tool: "patch", args: { path: "hello.txt", old: "hello", new: "Everdawn" } })
        : JSON.stringify({ kind: "final", summary: "resumed" });
    },
  });

  assert.equal(await readFile(path.join(run.workspace, "hello.txt"), "utf8"), "Everdawn\n");
  assert.equal((await run.log.read()).filter((event) => event.type === "tool.result" && event.data.operationId === "shared-edit").length, 1);
});

test("paths cannot escape through traversal or symlinks", async () => {
  const { root, run } = await fixture();
  const tools = new ToolRunner(run);
  await assert.rejects(tools.invoke("read", { path: "../source/hello.txt" }), /escapes workspace/);
  await symlink(path.join(root, "source", "hello.txt"), path.join(run.workspace, "link.txt"));
  await assert.rejects(tools.invoke("read", { path: "link.txt" }), /Symlink path denied/);
});

sandboxTest("commands run rootlessly in an isolated filesystem with network denied", async () => {
  const { run } = await fixture("test");
  const tools = new ToolRunner(run);
  const write = await tools.invoke("exec", { command: ["sh", "-c", "touch /outside && printf sandbox > generated.txt && id -u"] }, { operationId: "exec-write" });
  assert.equal(write.code, 0);
  assert.equal(write.stdout.trim(), "0");
  assert.equal(await readFile(path.join(run.workspace, "generated.txt"), "utf8"), "sandbox");
  await assert.rejects(readFile("/outside", "utf8"), { code: "ENOENT" });
  const network = await tools.invoke("exec", {
    command: ["node", "-e", "const s=require('net').connect(80,'1.1.1.1');s.on('error',()=>process.exit(0));setTimeout(()=>process.exit(1),500)"],
  }, { operationId: "exec-network" });
  assert.equal(network.code, 0);
  assert.equal(network.network, "deny");
});

sandboxTest("test output, final diff and complete action history remain observable", async () => {
  const { run } = await fixture("test");
  const tools = new ToolRunner(run);
  await tools.invoke("write", { path: "new.txt", content: "new\n" }, { operationId: "write-new" });
  const tested = await tools.invoke("test", { command: ["npm", "test"] }, { operationId: "test-1" });
  assert.equal(tested.code, 0);
  assert.match(tested.stdout, /ok/);
  const report = await observableState(run);
  assert.match(report.status, /new\.txt/);
  const history = await tools.invoke("history", { limit: 200 });
  assert.ok(history.events.some((event) => event.type === "tool.result" && event.data.tool === "test"));
  assert.ok(history.events.some((event) => event.type === "tool.result" && event.data.tool === "write"));
});

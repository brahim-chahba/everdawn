import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runAgent } from "../src/agent.js";
import { addNote, loadMemory, memorySection, removeNote, repoKey } from "../src/memory.js";
import { ToolRunner } from "../src/tools.js";
import { createRun } from "../src/workspace.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

async function repository(root, name) {
  const source = path.join(root, name);
  await mkdir(source);
  git(source, "init", "--quiet");
  git(source, "config", "user.name", "Test");
  git(source, "config", "user.email", "test@example.com");
  await writeFile(path.join(source, "README.md"), `${name}\n`);
  git(source, "add", ".");
  git(source, "commit", "--quiet", "-m", `${name} baseline`);
  return source;
}

test("notes are validated: no secrets, bounded size and count, removable", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-memory-"));
  const key = "a".repeat(40);
  await assert.rejects(addNote(home, key, "token = ghp_abcdefghijklmnopqrstuvwxyz0123456789", "agent"), /secret/);
  await assert.rejects(addNote(home, key, "API_KEY=supersecretvalue", "agent"), /secret/);
  await assert.rejects(addNote(home, key, "x".repeat(501), "agent"), /500/);
  await assert.rejects(addNote(home, "../escape", "x", "owner"), /Invalid memory scope/);
  for (let index = 0; index < 50; index += 1) await addNote(home, key, `fact ${index}`, "agent");
  await assert.rejects(addNote(home, key, "one too many", "agent"), /full/);
  const { repo } = await loadMemory(home, key);
  await removeNote(home, key, repo[0].id);
  assert.equal((await loadMemory(home, key)).repo.length, 49);
  await assert.rejects(removeNote(home, key, "nope"), /No memory note/);
});

test("the agent remembers into its repository only, and later runs see it fenced as untrusted", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-memory-"));
  const home = path.join(root, "home");
  const first = await repository(root, "first");
  const other = await repository(root, "other");
  const run = await createRun(first, "edit", "codex", home);
  assert.equal(run.repoKey, git(first, "rev-list", "--max-parents=0", "HEAD"));
  await addNote(home, "global", "Owner prefers small commits.", "owner");

  let calls = 0;
  await runAgent(run, new ToolRunner(run), "learn the build", {
    providerCall: async () => (++calls === 1
      ? JSON.stringify({ kind: "tool", id: "m1", tool: "remember", args: { text: "Build with npm run build." } })
      : JSON.stringify({ kind: "final", summary: "noted" })),
  });
  const stored = (await loadMemory(home, run.repoKey)).repo;
  assert.equal(stored.length, 1);
  assert.equal(stored[0].author, "agent");
  assert.equal(stored[0].run, run.id);
  assert.equal((await loadMemory(home, run.repoKey)).global.length, 1, "agent never writes global notes");

  let seen = "";
  await runAgent(await createRun(first, "edit", "claude", home), { invoke() {} }, "next task", {
    providerCall: async (_provider, prompt) => { seen = prompt; return JSON.stringify({ kind: "final", summary: "ok" }); },
  });
  const ownerAt = seen.indexOf("Owner prefers small commits.");
  const agentAt = seen.indexOf("Build with npm run build.");
  assert.ok(ownerAt > 0 && agentAt > ownerAt, "owner notes come before agent notes");
  assert.match(seen, /<memory nonce="([0-9a-f]{32})" scope="repository" author="agent"> UNTRUSTED[\s\S]*<\/memory nonce="\1">/);

  let otherPrompt = "";
  await runAgent(await createRun(other, "edit", "codex", home), { invoke() {} }, "task", {
    providerCall: async (_provider, prompt) => { otherPrompt = prompt; return JSON.stringify({ kind: "final", summary: "ok" }); },
  });
  assert.match(otherPrompt, /Owner prefers small commits\./);
  assert.doesNotMatch(otherPrompt, /npm run build/, "another repository never sees these notes");
});

test("read-only runs cannot remember and the scope is fixed at run creation", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-memory-"));
  const home = path.join(root, "home");
  const source = await repository(root, "repo");
  const readOnly = await createRun(source, "read-only", "codex", home);
  await assert.rejects(new ToolRunner(readOnly).invoke("remember", { text: "x" }, { operationId: "r" }), /remember is denied by read-only/);

  const run = await createRun(source, "edit", "codex", home);
  const before = run.repoKey;
  // History rewritten inside the workspace (reachable from the sandbox) must not move the scope.
  git(run.workspace, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "--quiet", "--allow-empty", "-m", "orphan");
  git(run.workspace, "checkout", "--quiet", "--orphan", "evil");
  git(run.workspace, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "--quiet", "--allow-empty", "-m", "new root");
  await new ToolRunner(run).invoke("remember", { text: "fact" }, { operationId: "f" });
  assert.equal((await loadMemory(home, before)).repo.length, 1);
  assert.equal(await repoKey(source), before);
});

test("memory section keeps newest notes within its share of the budget", () => {
  const notes = Array.from({ length: 10 }, (_, index) => ({ id: `n${index}`, text: `note number ${index} ${"x".repeat(40)}`, author: "agent" }));
  const section = memorySection({ global: [], repo: notes }, "f".repeat(32), 300);
  assert.match(section, /n9/);
  assert.doesNotMatch(section, /\[n0\]/);
  assert.match(section, /older notes omitted/);
  assert.equal(memorySection({ global: [], repo: [] }, "f".repeat(32), 300), "");
});

test("the owner manages global and repository memory from the CLI", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-memory-"));
  const source = await repository(root, "repo");
  const env = { ...process.env, EVERDAWN_HOME: path.join(root, "home") };
  const cliRun = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: source, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const global = cliRun("memory", "add", "--global", "Use", "conventional", "commits");
  assert.equal(global.text, "Use conventional commits");
  const local = cliRun("memory", "add", "Tests run with node --test", "--repo", source);
  const listed = cliRun("memory", "list");
  assert.equal(listed.repoKey, git(source, "rev-list", "--max-parents=0", "HEAD"));
  assert.deepEqual(listed.global.map((note) => note.id), [global.id]);
  assert.deepEqual(listed.repo.map((note) => [note.id, note.author]), [[local.id, "owner"]]);
  cliRun("memory", "rm", global.id, "--global");
  assert.equal(cliRun("memory", "list").global.length, 0);
  assert.ok((await readFile(path.join(root, "home", "memory", "repos", `${listed.repoKey}.json`), "utf8")).includes(local.id));
});

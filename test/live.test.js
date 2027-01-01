import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { deliver } from "../src/deliver.js";
import { putOut, takeBack, takeIn, waiting } from "../src/live.js";
import { snapshot } from "../src/roles.js";
import { ToolRunner } from "../src/tools.js";
import { checkpoint, createRun, git, loadRun } from "../src/workspace.js";

const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;

// A project with one commit, and a session that is in step with it.
async function fixture(prepare = async () => {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-live-"));
  const project = path.join(root, "project");
  await mkdir(project);
  const at = (name) => path.join(project, name);
  await writeFile(at("a.txt"), "one\ntwo\nthree\n");
  await writeFile(at("b.txt"), "b\n");
  await writeFile(at(".gitignore"), "node_modules\n");
  await git(project, ["init", "--quiet"]);
  await git(project, ["config", "user.name", "T"]);
  await git(project, ["config", "user.email", "t@example.com"]);
  await git(project, ["add", "."]);
  await git(project, ["commit", "--quiet", "-m", "x"]);
  await prepare(at);
  const home = path.join(project, ".everdawn"); // the default place, inside the project
  const run = await createRun(project, "test", "local", home);
  assert.equal(await takeIn(run), true);
  const inCopy = (name) => path.join(run.workspace, name);
  const finish = async () => { const work = await waiting(run); await putOut(run, work); return work.files; };
  return { project, run, at, inCopy, finish };
}
const text = (file) => readFile(file, "utf8");
const missing = (file) => assert.rejects(access(file));

test("the copy starts with the owner's uncommitted files, without keys, and the diff shows only the agent's work", async () => {
  const { project, run, at, inCopy, finish } = await fixture(async (file) => {
    await writeFile(file("a.txt"), "one\ntwo\nthree\nmine\n");
    await writeFile(file("new.txt"), "new\n");
    await writeFile(file(".env"), "KEY=invented\n");
    await rm(file("b.txt"));
  });
  const index = await git(project, ["diff", "--cached", "--name-only"]);
  assert.equal(await text(inCopy("a.txt")), "one\ntwo\nthree\nmine\n");
  assert.equal(await text(inCopy("new.txt")), "new\n");
  await Promise.all([missing(inCopy(".env")), missing(inCopy("b.txt")), missing(inCopy(".everdawn"))]);
  await writeFile(inCopy("new.txt"), "newer\n");
  assert.deepEqual(await finish(), ["new.txt"]);
  assert.equal(await text(at("new.txt")), "newer\n");
  assert.equal(await text(at(".env")), "KEY=invented\n");
  assert.equal(await git(run.workspace, ["diff", "--name-only", "HEAD"]), "new.txt");
  assert.equal(await git(project, ["diff", "--cached", "--name-only"]), index, "the owner's index is untouched");
  const copy = await snapshot(run, await checkpoint(run, "check"), "review");
  assert.equal(await git(copy.workspace, ["diff", "--name-only", "HEAD"]), "new.txt", "a check does not blame the agent for the owner's edits");
});

test("the owner and the agent take turns, across a commit and a restart", async () => {
  const { project, run, at, inCopy, finish } = await fixture();
  await writeFile(inCopy("a.txt"), "ONE\ntwo\nthree\n");
  await writeFile(inCopy("made.txt"), "agent\n");
  await finish();
  await writeFile(at("a.txt"), "ONE\ntwo\nTHREE\n");
  await rm(at("made.txt"));
  const again = await loadRun(run.id, run.home);
  assert.equal(await takeIn(again), true);
  assert.equal(await text(inCopy("a.txt")), "ONE\ntwo\nTHREE\n");
  await missing(inCopy("made.txt"));
  await git(project, ["commit", "--quiet", "-am", "keep"]);
  await takeIn(again);
  assert.equal(again.baseHead, await git(project, ["rev-parse", "HEAD"]));
  assert.equal(await git(again.workspace, ["diff", "HEAD"]), "");
});

test("an edit the owner makes during the work survives, and a clash changes nothing", async () => {
  const { run, at, inCopy } = await fixture();
  await writeFile(inCopy("a.txt"), "ONE\ntwo\nthree\n");
  await writeFile(at("b.txt"), "mine\n");
  await putOut(run, await waiting(run));
  assert.deepEqual([await text(at("a.txt")), await text(at("b.txt"))], ["ONE\ntwo\nthree\n", "mine\n"]);
  assert.equal(await takeIn(run), true);
  assert.equal(await text(inCopy("b.txt")), "mine\n");
  await writeFile(inCopy("a.txt"), "agent\n");
  await writeFile(inCopy("b.txt"), "agent\n");
  await writeFile(at("a.txt"), "owner\n");
  await assert.rejects(waiting(run).then((work) => putOut(run, work)), /do not fit your files/);
  assert.deepEqual([await text(at("a.txt")), await text(at("b.txt"))], ["owner\n", "mine\n"]);
  assert.equal(await takeIn(run), false, "work that waits is not overwritten");
  assert.equal(await text(inCopy("a.txt")), "agent\n");
});

test("taking back restores the project to the owner's own last edit", async () => {
  const { run, at, inCopy, finish } = await fixture(async (file) => writeFile(file("a.txt"), "mine\n"));
  await writeFile(inCopy("a.txt"), "agent\n");
  await writeFile(inCopy("made.bin"), Buffer.from([0, 255, 1]));
  await finish();
  await writeFile(inCopy("b.txt"), "not in the project yet\n");
  await takeBack(run);
  assert.equal(await text(at("a.txt")), "mine\n");
  await missing(at("made.bin"));
  assert.deepEqual([await text(inCopy("a.txt")), await text(inCopy("b.txt"))], ["mine\n", "b\n"]);
  assert.deepEqual((await waiting(run)).files, []);
});

test("a branch keeps the owner's uncommitted changes in a commit of their own", async () => {
  const { project, run, inCopy } = await fixture(async (file) => writeFile(file("a.txt"), "mine\n"));
  await writeFile(inCopy("b.txt"), "agent\n");
  await deliver(run, { branch: "work", title: "Agent" });
  assert.equal(await git(project, ["log", "--format=%s", "work"]), "Agent\nChanges that were not committed yet\nx");
  assert.equal(await git(project, ["diff", "--name-only", "work~1", "work"]), "b.txt");
});

test("in the chat, work lands in the project, risky work asks first, and undo takes it back", async () => {
  const { project, at } = await fixture(async (file) => writeFile(file("a.txt"), "mine\n"));
  const write = (id, file, content) => ({ kind: "tool", id, tool: "write", args: { path: file, content } });
  const done = { kind: "final", summary: "done" };
  const replies = [write("1", "a.txt", "agent\n"), done, write("2", ".vscode/tasks.json", "{}\n"), done];
  const server = createServer((_request, response) => response.setHeader("content-type", "application/json").end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replies.shift()) } }] })));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-home-"));
    await writeFile(path.join(home, "shell.json"), JSON.stringify({ provider: "local", mode: "solo" }));
    const shell = `import(${JSON.stringify(new URL("../src/shell.js", import.meta.url).href)}).then(({ startShell }) => startShell(${JSON.stringify(project)}))`;
    const child = spawn(process.execPath, ["-e", shell], { env: { ...process.env, EVERDAWN_HOME: home, EVERDAWN_LOCAL_BASE_URL: `http://127.0.0.1:${server.address().port}`, EVERDAWN_LOCAL_MODEL: "m" } });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
    const type = async (line, answer) => {
      const from = output.length;
      child.stdin.write(`${line}\n`);
      for (let i = 0; !answer.test(output.slice(from)); i += 1) { assert.ok(i < 300, output); await new Promise((resolve) => setTimeout(resolve, 100)); }
    };
    await type("change a", /In your files[^]*Nothing is committed/);
    assert.equal(await text(at("a.txt")), "agent\n");
    await type("/undo", /Taken back/);
    assert.equal(await text(at("a.txt")), "mine\n");
    await type("add a task", /by themselves?: \.vscode\/tasks\.json[^]*\[y\/N\]/);
    await missing(at(".vscode"));
    await type("n", /Not in your files yet/);
    await type("/apply", /\[y\/N\]/);
    await type("y", /In your files/);
    await access(at(".vscode/tasks.json"));
    child.stdin.end("/exit\n");
    await new Promise((resolve) => child.on("close", resolve));
  } finally { server.close(); server.closeAllConnections(); }
});

sandboxTest("commands can use the installed packages but not change them", async () => {
  const { run, at, inCopy } = await fixture(async (file) => {
    await mkdir(file("node_modules/dep"), { recursive: true });
    await writeFile(file("node_modules/dep/index.js"), "module.exports = 42;\n");
  });
  const go = (target, script) => new ToolRunner(target).exec({ command: ["node", "-e", script] });
  const used = await go(run, 'console.log(require("dep")); require("fs").writeFileSync("made.txt", "x")');
  assert.deepEqual([used.code, used.stdout.trim()], [0, "42"], used.stderr);
  await access(inCopy("made.txt"));
  await missing(inCopy("node_modules"));
  assert.notEqual((await go(run, 'require("fs").writeFileSync("node_modules/dep/index.js", "")')).code, 0);
  assert.equal(await text(at("node_modules/dep/index.js")), "module.exports = 42;\n");
  const copy = await snapshot(run, await checkpoint(run, "check"), "tests");
  assert.equal((await go({ ...run, workspace: copy.workspace }, 'require("dep")')).code, 0, "a check has them too");
});

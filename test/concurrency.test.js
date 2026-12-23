import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, writeFile, access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { EventLog } from "../src/event-log.js";
import { withLock } from "../src/lock.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const url = (name) => JSON.stringify(new URL(`../src/${name}`, import.meta.url).href);
const temp = () => mkdtemp(path.join(os.tmpdir(), "everdawn-lock-"));

function script(code) {
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  return { child, done: new Promise((resolve) => child.on("close", (code, signal) => resolve({ code, signal, out }))), output: () => out };
}

test("parallel writers, in one process and in several, keep one valid hash chain", async () => {
  const file = path.join(await temp(), "events.jsonl");
  const writer = (name) => script(`import { EventLog } from ${url("event-log.js")};
    const log = new EventLog(${JSON.stringify(file)}, { agent: ${JSON.stringify(name)} });
    for (let i = 0; i < 25; i += 1) await log.append("tick", { i });`);
  const children = ["a", "b", "c", "d"].map((name) => writer(name).done);
  const [first, second] = [new EventLog(file), new EventLog(file, { agent: "tester" })];
  await Promise.all(Array.from({ length: 25 }, (_item, i) => [first.append("tick", { i }), second.append("tick", { i }), first.read()]).flat());
  for (const result of await Promise.all(children)) assert.equal(result.code, 0, result.out);
  const events = await first.read();
  assert.equal(events.length, 150);
  for (const agent of ["a", "b", "c", "d", "tester", undefined]) {
    assert.deepEqual(events.filter((event) => event.agent === agent).map((event) => event.data.i), Array.from({ length: 25 }, (_item, i) => i), `events of ${agent} are complete and in order`);
  }
  assert.deepEqual((await readdir(path.dirname(file))), ["events.jsonl"], "no lock files stay behind");
});

test("a lock left by a crashed process is taken over; a live or foreign one is not", async () => {
  const file = path.join(await temp(), "events.jsonl");
  const lock = `${file}.lock`;
  const hold = `import { withLock } from ${url("lock.js")}; await withLock(${JSON.stringify(lock)}, async () => { console.log("held"); setInterval(() => {}, 1000); await new Promise(() => {}); }, { purpose: "Test" });`;
  const holder = script(hold);
  while (!holder.output().includes("held")) await new Promise((resolve) => setTimeout(resolve, 20));
  await assert.rejects(withLock(lock, () => {}, { wait: 50, purpose: "Test" }), new RegExp(`Test is held by process ${holder.child.pid}`));
  holder.child.kill("SIGKILL");
  await holder.done;
  // Many processes notice the dead owner together; every append must still survive.
  const writers = Array.from({ length: 6 }, () => script(`import { EventLog } from ${url("event-log.js")}; const log = new EventLog(${JSON.stringify(file)}); for (let i = 0; i < 5; i += 1) await log.append("tick", {});`).done);
  for (const result of await Promise.all(writers)) assert.equal(result.code, 0, result.out);
  assert.equal((await new EventLog(file).read()).length, 30);

  await writeFile(lock, JSON.stringify({ pid: 999_999_999, start: "1", host: "another-machine", purpose: "Test" }));
  await assert.rejects(withLock(lock, () => {}, { wait: 0, purpose: "Test" }), /another-machine.*delete/);
  await writeFile(lock, JSON.stringify({ pid: process.pid, start: "1", host: os.hostname() }));
  assert.equal(await withLock(lock, () => "reused id", { wait: 1000 }), "reused id");
  await assert.rejects(withLock(lock, () => { throw new Error("inner"); }), /inner/);
  await assert.rejects(access(lock), "a failing action releases the lock");
});

test("a half-written last entry is an integrity failure, and an agent name cannot be altered", async () => {
  const file = path.join(await temp(), "events.jsonl");
  await new EventLog(file, { agent: "reviewer" }).append("tick", {});
  const whole = await readFile(file, "utf8");
  await writeFile(file, whole.replace('"reviewer"', '"implementer"'));
  await assert.rejects(new EventLog(file).read(), /integrity failure/);
  await writeFile(file, whole.slice(0, -5));
  await assert.rejects(new EventLog(file).read(), /last entry is incomplete/);
});

test("only one command at a time may write in a run; reading stays possible", async () => {
  const root = await temp();
  const source = path.join(root, "source");
  await mkdir(source);
  await writeFile(path.join(source, "a.txt"), "a\n");
  for (const args of [["init", "--quiet"], ["add", "."], ["-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "--quiet", "-m", "x"]]) assert.equal(spawnSync("git", args, { cwd: source }).status, 0);
  const home = path.join(root, "home");
  const everdawn = (...args) => spawnSync(process.execPath, [cli, ...args], { env: { ...process.env, EVERDAWN_HOME: home }, encoding: "utf8" });
  const { id } = JSON.parse(everdawn("create", source).stdout);
  const write = ["tool", id, "write", JSON.stringify({ path: "b.txt", content: "b" })];
  await withLock(path.join(home, "runs", id, "writer.lock"), async () => {
    const refused = everdawn(...write);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /This run is held by process/);
    assert.equal(everdawn("tool", id, "read", JSON.stringify({ path: "a.txt" })).status, 0);
    assert.equal(everdawn("status", id).status, 0);
  });
  assert.equal(everdawn(...write).status, 0);
});

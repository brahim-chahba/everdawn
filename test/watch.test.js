import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgent } from "../src/agent.js";
import { roleLogs } from "../src/roles.js";
import { ToolRunner } from "../src/tools.js";
import { missionState, serveWatch } from "../src/watch.js";
import { createRun } from "../src/workspace.js";

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "everdawn-watch-"));
  const source = path.join(root, "source");
  await mkdir(source);
  await writeFile(path.join(source, "hello.txt"), "hello\n");
  for (const args of [["init", "--quiet"], ["add", "."], ["-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "--quiet", "-m", "x"]]) assert.equal(spawnSync("git", args, { cwd: source }).status, 0);
  const home = path.join(root, "home");
  return { root, home, run: await createRun(source, "edit", "codex", home) };
}

const get = (port, url, options = {}) => new Promise((resolve, reject) => {
  http.request({ host: "127.0.0.1", port, path: url, ...options }, (response) => {
    let body = "";
    response.on("data", (chunk) => { body += chunk; }).on("end", () => resolve({ code: response.statusCode, body }));
  }).on("error", reject).end();
});

test("Mission Control follows a real run: refusal, rejection, repair and acceptance", async () => {
  const { run } = await fixture();
  const phases = [];
  let writes = 0;
  let reviews = 0;
  const providerCall = async (_provider, prompt) => {
    phases.push(missionState(await run.log.read(), await roleLogs(run), true).phase);
    if (prompt.startsWith("You are the planner")) return JSON.stringify({ kind: "plan", steps: [{ text: "Change hello.txt", status: "pending" }] });
    if (prompt.startsWith("You are an independent code reviewer")) {
      reviews += 1;
      if (reviews % 2) return JSON.stringify({ kind: "tool", id: "r", tool: "read", args: { path: "hello.txt" } });
      return JSON.stringify(reviews === 2 ? { kind: "final", verdict: "reject", defects: ["hello.txt: wrong word"], summary: "" } : { kind: "final", verdict: "accept", defects: [], summary: "" });
    }
    writes += 1;
    return JSON.stringify([
      { kind: "tool", id: "bad", tool: "exec", args: { command: ["ls"] } }, // the edit profile has no exec
      { kind: "tool", id: "w1", tool: "write", args: { path: "hello.txt", content: "one\n" } },
      { kind: "final", summary: "first" },
      { kind: "tool", id: "w2", tool: "write", args: { path: "hello.txt", content: "two\n" } },
      { kind: "final", summary: "second" },
    ][writes - 1]);
  };
  await runAgent(run, new ToolRunner(run), "Greet better", { providerCall, plan: {}, verify: { review: true } });
  assert.deepEqual([...new Set(phases)], ["planning", "writing", "checking", "repairing"]);

  const state = missionState(await run.log.read(), await roleLogs(run), false);
  assert.equal(state.task, "Greet better");
  assert.equal(state.phase, "accepted");
  assert.equal(state.repairs, 1);
  assert.deepEqual(state.agents.map(({ role, status }) => [role, status]), [["planner", "done"], ["writer", "done"], ["reviewer", "accept"]]);
  assert.equal(state.agents[2].rounds, 2);
  assert.equal(state.guard.refused.length, 1);
  assert.match(state.guard.refused[0].text, /Refused exec/);
  assert.ok(state.events.some((entry) => entry.agent === "everdawn" && entry.text === "Sent back: hello.txt: wrong word"));

  // A person's own command afterwards is theirs, and does not reopen the finished task.
  await new ToolRunner(run).invoke("list", {});
  const later = missionState(await run.log.read(), await roleLogs(run), false);
  assert.equal(later.phase, "accepted");
  assert.equal(later.events.at(-1).agent, "you");

  // The next task starts from a clean screen, and one whose process died is not shown as working.
  await run.log.append("run.started", { task: "Second", helpers: [] });
  const next = missionState(await run.log.read(), await roleLogs(run), true);
  assert.deepEqual([next.task, next.phase, next.repairs, next.agents.length, next.tokens], ["Second", "writing", 0, 1, 0]);
  assert.equal(missionState(await run.log.read(), [], false).phase, "interrupted");
});

test("Mission Control's server only reads, answers only local names and never follows a planted link", async (t) => {
  const { root, home, run } = await fixture();
  await writeFile(path.join(root, "secret.txt"), "top-secret");
  await symlink(path.join(root, "secret.txt"), path.join(run.workspace, "link.txt"));
  await writeFile(path.join(run.workspace, "new.txt"), "fresh line\n");
  const { server, port } = await serveWatch({ home, port: 0 });
  t.after(() => server.close());
  assert.equal(server.address().address, "127.0.0.1");
  const before = await readFile(run.log.file, "utf8");

  assert.match((await get(port, "/")).body, /Mission Control/);
  assert.deepEqual(JSON.parse((await get(port, "/api/runs")).body).map(({ id }) => id), [run.id]);
  const shown = await get(port, `/api/runs/${run.id}`);
  assert.equal(JSON.parse(shown.body).phase, "waiting");
  assert.match(JSON.parse(shown.body).diff, /\+fresh line/);
  assert.doesNotMatch(shown.body, /top-secret/);

  assert.equal((await get(port, "/api/runs", { headers: { host: "evil.example" } })).code, 403);
  assert.equal((await get(port, "/api/runs", { method: "POST" })).code, 405);
  for (const url of ["/api/runs/..", "/api/runs/%2e%2e%2fx", "/api/runs/none", "/run.json"]) assert.equal((await get(port, url)).code, 404, url);
  assert.equal(await readFile(run.log.file, "utf8"), before);

  // A run whose process was killed leaves its lock behind; it is not shown as working.
  await run.log.append("run.started", { task: "Killed", helpers: [] });
  await writeFile(path.join(run.directory, "writer.lock"), JSON.stringify({ pid: 999_999_999, start: "1", host: os.hostname() }));
  assert.equal(JSON.parse((await get(port, `/api/runs/${run.id}`)).body).phase, "interrupted");

  await writeFile(run.log.file, before.replace("baseline", "b4seline"));
  const tampered = JSON.parse((await get(port, `/api/runs/${run.id}`)).body);
  assert.match(tampered.tampered, /integrity failure at sequence 2/);
  assert.equal(tampered.events, undefined);
});

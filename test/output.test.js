import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildContext } from "../src/context.js";
import { collector, cutMiddle, withoutPassedTests } from "../src/output.js";
import { createRun } from "../src/workspace.js";

const many = (line) => Array.from({ length: 12 }, (_, index) => line(index)).join("\n");

async function realRun(reporter, bad) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "everdawn-output-"));
  await writeFile(path.join(cwd, "x.test.js"), `const t=require("node:test"),a=require("node:assert");for(let i=0;i<300;i++)t("case "+i,()=>a.strictEqual(i===${bad}?41:42,42));`);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // set by the outer test run
  return spawnSync(process.execPath, ["--test", `--test-reporter=${reporter}`, "x.test.js"], { cwd, env, encoding: "utf8" }).stdout;
}

for (const reporter of ["tap", "spec"]) {
  test(`a real ${reporter} run keeps the failing test whole and drops the passed ones`, async () => {
    const raw = await realRun(reporter, 217);
    const shown = withoutPassedTests(raw);
    assert.match(shown, /case 217/);
    assert.match(shown, /41 !== 42/);
    assert.match(shown, /fail 1/);
    assert.match(shown, /^\[299 lines about passed tests left out\]/);
    assert.doesNotMatch(shown, /case 216/);
    assert.ok(shown.length < raw.length / 5, `${shown.length} of ${raw.length}`);
  });
}

test("other test runners: only lines that say passed are dropped", () => {
  for (const [passed, failed] of [
    [(i) => `test_a.py::test_${i} PASSED [ 1%]`, "test_a.py::test_x FAILED [ 9%]"],
    [(i) => `--- PASS: Test${i} (0.00s)`, "--- FAIL: TestX (0.00s)"],
    [(i) => `test m::t${i} ... ok`, "test m::x ... FAILED"],
    [(i) => `  ✓ works ${i} (2 ms)`, "  ✕ breaks (2 ms)"],
    [(i) => `ok ${i} - works`, "not ok 13 - breaks"],
    [(i) => `ok ${i} - works`, "ok 13 - later # TODO not finished"],
  ]) assert.equal(withoutPassedTests(`${many(passed)}\n${failed}\nend`), `[12 lines about passed tests left out]\n${failed}\nend`);
});

test("short test output and ordinary output are not touched", () => {
  for (const text of ["ok 1 - a\nok 2 - b", "", "plain\n---\ntext\n...\nmore", many((i) => `line ${i} ok`)]) assert.equal(withoutPassedTests(text), text);
});

test("a long output keeps its start and its end", () => {
  assert.equal(cutMiddle("short", 10), "short");
  assert.match(cutMiddle(`START${"x".repeat(1000)}END`, 100), /^START[^]*left out[^]*END$/);
  const stream = collector(1000);
  stream.add("START");
  for (let index = 0; index < 1000; index += 1) stream.add("0123456789");
  stream.add("END");
  assert.match(stream.text(), /^START[^]*left out[^]*END$/);
  assert.ok(stream.text().length < 2100);
  const small = collector(1000);
  for (const chunk of ["a", "b", "x".repeat(900), "c"]) small.add(chunk);
  assert.equal(small.text(), `ab${"x".repeat(900)}c`);
});

test("the model sees the failure at the end of a long output, and the log keeps the output", async () => {
  const source = await mkdtemp(path.join(os.tmpdir(), "everdawn-output-"));
  await writeFile(path.join(source, "a.txt"), "a\n");
  for (const args of [["init", "--quiet"], ["add", "."], ["-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "--quiet", "-m", "a"]]) assert.equal(spawnSync("git", args, { cwd: source }).status, 0);
  const run = await createRun(source, "test", "local", path.join(source, "..", `${path.basename(source)}-home`));
  const stdout = `${many((i) => `ok ${i} - works`)}\n${"noise\n".repeat(5000)}not ok 13 - breaks`;
  await run.log.append("tool.result", { tool: "test", operationId: "1", result: { code: 1, stdout, stderr: "" } });
  const shown = JSON.stringify((await buildContext(run, 8_000)).lastToolOutcome);
  assert.match(shown, /not ok 13 - breaks/);
  assert.match(shown, /12 lines about passed tests left out/);
  assert.equal((await run.log.read()).at(-1).data.result.stdout, stdout);
});

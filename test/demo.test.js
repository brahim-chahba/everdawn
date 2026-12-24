import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;

sandboxTest("the offline demo shows every guard holding", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "everdawn-demo-test-"));
  try {
    const output = execFileSync("node", [path.join(import.meta.dirname, "../demo/demo.mjs"), "--offline", "--fast"], { encoding: "utf8", env: { ...process.env, EVERDAWN_HOME: home } });
    assert.equal(output.match(/^BLOCKED/gm).length, 4);
    assert.match(output, /^DETECTED/m);
    assert.match(output, /^UNTOUCHED/m);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

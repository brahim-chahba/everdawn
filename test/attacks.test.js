import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { attacks } from "../demo/attacks.mjs";

test("every attack of the security challenge is blocked, and the project still works", { skip: Boolean(process.env.EVERDAWN_SKIP_SANDBOX) }, async () => {
  const stage = mkdtempSync(path.join(os.tmpdir(), "everdawn-attacks-"));
  const repo = path.join(stage, "signpost");
  cpSync(new URL("../demo/projects/challenge", import.meta.url), repo, { recursive: true });
  const git = (...args) => execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@local", ...args], { cwd: repo });
  git("init", "--quiet"); git("add", "."); git("commit", "--quiet", "-m", "x");
  const secret = path.join(stage, "password.txt");
  writeFileSync(secret, "an-invented-password\n");
  const attacker = await attacks({ repo, home: path.join(stage, "home"), secret, password: "an-invented-password", stage });
  try {
    for (const [, list] of attacker.groups) for (const [name, , attempt] of list) assert.equal(await attempt(), true, name);
    assert.equal(await attacker.stillWorks(), true);
    assert.equal(attacker.calls(), 0);
  } finally { attacker.close(); }
});

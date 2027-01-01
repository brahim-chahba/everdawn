import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.join(import.meta.dirname, "..");

test("the package runs without a clone and keeps its data in the home folder", async (t) => {
  const temporary = await mkdtemp(path.join(tmpdir(), "everdawn-install-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const [home, project] = ["home", "project"].map((name) => path.join(temporary, name));
  await mkdir(home);
  const [{ filename, files }] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", temporary], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  assert.deepEqual(files.map((file) => file.path).filter((file) => /(^|\/)(\.env|\.everdawn)|^test\//.test(file)), []);
  execFileSync("tar", ["-xzf", path.join(temporary, filename), "-C", temporary]);
  const installed = path.join(temporary, "package");
  await symlink(path.join(root, "node_modules"), path.join(installed, "node_modules"));

  execFileSync("git", ["init", "--quiet", project]);
  execFileSync("git", ["-C", project, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "--quiet", "--allow-empty", "-m", "start"]);
  const env = { ...process.env, HOME: home };
  delete env.EVERDAWN_HOME;
  const everdawn = (...args) => execFileSync(process.execPath, [path.join(installed, "src/cli.js"), ...args], { cwd: project, env, encoding: "utf8" });
  const { id } = JSON.parse(everdawn("create", ".", "--provider", "cloud"));
  assert.ok(existsSync(path.join(home, ".everdawn", "runs", id, "run.json")));
  assert.equal(existsSync(path.join(installed, ".everdawn")), false);
  assert.match(everdawn("runs"), new RegExp(id));
  if (!process.env.EVERDAWN_SKIP_SANDBOX) assert.match(everdawn("doctor"), /Everdawn can run here/);

  await writeFile(path.join(home, ".everdawn", ".env"), `EVERDAWN_HOME=${path.join(temporary, "elsewhere")}\n`);
  assert.doesNotMatch(everdawn("runs"), new RegExp(id)); // so the settings file in the home folder was read
});

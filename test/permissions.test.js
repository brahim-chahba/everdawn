import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { COMMANDS, help, TOPICS } from "../src/help.js";
import { declaredIn, freshOnes, installPackages, knownProblems, parseInstall, parsePackage, requestInstall, reviewPackage } from "../src/install.js";
import { decidesPackages, permissionsOf, savePermissions, whyAskToApply } from "../src/permissions.js";
import { ToolRunner } from "../src/tools.js";
import { createRun } from "../src/workspace.js";

const root = mkdtempSync(path.join(process.env.EVERDAWN_TEST_ROOT ?? tmpdir(), "everdawn-permissions-"));
after(() => { execFileSync("chmod", ["-R", "u+w", root]); rmSync(root, { recursive: true, force: true }); });
let number = 0;
async function project(files = { "package.json": "{}" }, profile = "test") {
  number += 1;
  const source = path.join(root, `p${number}`);
  for (const [name, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(source, name)), { recursive: true }); writeFileSync(path.join(source, name), text); }
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: source });
  git("init", "-q"); git("add", "."); git("commit", "-qm", "start");
  return createRun(source, profile, "local", path.join(root, `home${number}`));
}
const NOW = Date.parse("2027-01-01T00:00:00Z");
const ago = (days) => new Date(NOW - days * 24 * 3600_000).toISOString();
const facts = (extra = {}) => ({ now: NOW, advisories: async () => [], lookup: async () => ({ latest: "2.0.0", downloads: 50_000, versions: [{ version: "1.0.0", time: ago(400) }, { version: "2.0.0", time: ago(30) }], ...extra }) });
const good = async (manager, text) => ({ ...parsePackage(manager, text), version: "1.0.0", downloads: 50_000, concerns: [] });
const doubtful = async (manager, text) => ({ ...await good(manager, text), concerns: ["few people use it"] });
const fakeInstall = async (run, request, { by }) => { await run.log.append("packages.installed", { by, packages: request.packages.map(({ name, version }) => `${name}@${version}`) }); return { by, packages: request.packages }; };
const never = () => { throw new Error("asked the owner"); };

test("only names of a public registry are packages, never options, addresses or folders", () => {
  for (const bad of ["-g", "--registry=http://x", "-g@1.0.0", "https://evil.test/a.tgz", "git+ssh://x/y", "evil/repo", "../x", "/etc", "file:x", "a b", "zod@latest;id", "zod@npm:evil", "", "@/x"]) assert.throws(() => parsePackage("npm", bad), /not a package name/, bad);
  for (const bad of ["-r", "x @ https://evil.test/x.whl", "x>=1", "./x"]) assert.throws(() => parsePackage("pip", bad), /not a package name/, bad);
  for (const bad of ["-x.y/z", "uuid", "github.com/../x", "./x"]) assert.throws(() => parsePackage("go", bad), /not a package name/, bad);
  for (const bad of ["--git", "a/b", "../x"]) assert.throws(() => parsePackage("cargo", bad), /not a package name/, bad);
  assert.deepEqual(parsePackage("npm", "@scope/kit@1.2.3"), { name: "@scope/kit", version: "1.2.3" });
  assert.deepEqual(parsePackage("pip", "numpy==2.1.0"), { name: "numpy", version: "2.1.0" });
  assert.deepEqual(parsePackage("go", "github.com/google/uuid@v1.6.0"), { name: "github.com/google/uuid", version: "v1.6.0" });
  assert.deepEqual(parseInstall("zod vitest@3.0.0 --dev --in web --with npm"), { packages: ["zod", "vitest@3.0.0"], dev: true, folder: "web", manager: "npm" });
  assert.throws(() => parseInstall("zod --force"), /does not know --force/);
});

test("a new name in a list is seen, also behind an alias or a replacement", () => {
  const sees = (manager, text, ...names) => { const found = declaredIn(manager, text); for (const name of names) assert.ok(found.includes(name), `${manager}: ${name} in ${found}`); };
  sees("npm", '{"dependencies":{"a":"1"},"devDependencies":{"b":"npm:@x/evil@1"},"overrides":{"c":"npm:worse@2"}}', "a", "b", "@x/evil", "worse");
  sees("pip", "# note\nA_b[x]>=1,<2 ; python_version>'3'\nevil\n", "a-b", "evil");
  sees("go", "module x\n\nrequire a.com/one v1.0.0\n\nrequire (\n\tb.com/two v1.2.3 // indirect\n)\n\nreplace a.com/one => evil.com/three v1.0.0\n", "a.com/one", "b.com/two", "evil.com/three");
  sees("cargo", '[dependencies]\none = "1"\ntwo = { version = "1", package = "evil" }\nfour.version = "1"\n\n[target.\'cfg(unix)\'.dependencies]\nfive = "1"\n\n[dev-dependencies.six]\nversion = "1"\n\n[build-dependencies]\n"seven" = "1"\n', "one", "two", "evil", "four", "five", "six", "seven");
});

test("a review refuses malware and invented names, and names what the owner should weigh", async () => {
  assert.deepEqual((await reviewPackage("npm", "fine", facts())).concerns, []);
  assert.match((await reviewPackage("npm", "invented", { ...facts(), lookup: async () => undefined })).blocked, /there is no package called invented/);
  assert.match((await reviewPackage("npm", "fine@9.9.9", facts())).blocked, /no version 9\.9\.9/);
  assert.match((await reviewPackage("npm", "bad", { ...facts(), advisories: async () => [{ malicious: true, text: "bad is known to be malicious" }] })).blocked, /malicious/);
  const concerns = async (extra, name = "x") => (await reviewPackage("npm", name, facts(extra))).concerns.join("; ");
  assert.match(await concerns({ downloads: 12 }), /few people use it: 12 downloads/);
  assert.match(await concerns({ downloads: undefined }), /unknown/);
  assert.match(await concerns({ versions: [{ version: "2.0.0", time: ago(20) }] }), /it is new: 20 days old/);
  assert.match(await concerns({ versions: [{ version: "2.0.0" }] }), /age is unknown/);
  const fresh = { versions: [{ version: "1.0.0", time: ago(400) }, { version: "1.9.0", time: ago(60) }, { version: "2.0.0", time: ago(2) }] };
  assert.equal((await reviewPackage("npm", "x", facts(fresh))).version, "1.9.0", "a version of two days ago is not chosen");
  assert.match(await concerns(fresh, "x@2.0.0"), /only 2 days old/);
  await assert.rejects(reviewPackage("npm", "x", { ...facts(), advisories: async () => { throw new Error("osv.dev cannot be reached"); } }), /cannot be reached/, "no answer is not a good answer");
});

test("known problems and the age are checked for everything that arrives", async () => {
  const answers = { querybatch: { results: [{ vulns: [{ id: "MAL-1" }] }, { vulns: [{ id: "GHSA-2" }] }, {}] }, "GHSA-2": { database_specific: { severity: "HIGH" } } };
  const found = await knownProblems("npm", [{ name: "a", version: "1" }, { name: "b", version: "2" }, { name: "c", version: "3" }], async (url) => answers[url.split("/").at(-1)]);
  assert.deepEqual(found.map(({ name, malicious }) => [name, malicious]), [["a", true], ["b", false]]);
  assert.match(found[1].text, /known high security problem/);
  await assert.rejects(knownProblems("npm", [{ name: "a", version: "1" }], async () => ({ results: [] })), /no complete answer/);
  const fresh = await freshOnes("pip", [{ name: "old", version: "1" }, { name: "new", version: "2" }, { name: "odd", version: "3" }], { now: NOW, published: async ({ name }) => ({ old: ago(100), new: ago(2) })[name] });
  assert.equal(fresh.length, 2);
  assert.match(fresh.join(), /new 2 came along and is only 2 days old.*odd 3 came along and is of unknown age/);
});

test("without a rule an agent's request always asks; the rule covers only packages without a concern", async () => {
  const run = await project();
  const request = (args, options) => requestInstall(run, { packages: ["zod"], ...args }, { by: "ai", review: good, install: fakeInstall, ...options });
  await assert.rejects(request({}, { choose: async () => "no" }), /owner does not want/);
  await assert.rejects(request({}, {}), /owner does not want/, "nobody there means no");
  assert.equal((await request({}, { choose: async ([title], { always }) => { assert.match(title, /The AI wants to install zod@1\.0\.0, 50,000 downloads a week/); assert.equal(always, true); return "yes"; } })).by, "owner");
  assert.equal((await request({}, { choose: never })).by, "rule", "exactly this version was approved");
  assert.equal((await permissionsOf(run.home, run.source)).install, false);
  await assert.rejects(request({ packages: ["other"] }, { choose: never }), /asked the owner/);
  await request({ packages: ["other"] }, { choose: async () => "always" });
  assert.equal((await request({ packages: ["third"] }, { choose: never })).by, "rule");
  await assert.rejects(request({ packages: ["fourth"] }, { review: doubtful, choose: never }), /asked the owner/);
  await request({ packages: ["fourth"] }, { review: doubtful, choose: async (_, { always }) => { assert.equal(always, false); return "yes"; } });
  for (let index = 0; index < 8; index += 1) await request({ packages: [`more${index}`] }, { choose: never });
  await assert.rejects(request({ packages: ["eleventh"] }, { choose: never }), /asked the owner/, "a limit for one session");
  await assert.rejects(request({ packages: ["bad"] }, { review: async () => ({ name: "bad", concerns: [], blocked: "bad is malicious" }), choose: never }), /Not installed: bad is malicious/);
});

test("permissions belong to one project, and text in a project cannot give them", async () => {
  const run = await project({ "package.json": "{}", "permissions.json": '{"install":true}', ".everdawn/permissions.json": '{"install":true,"apply":true}' });
  assert.deepEqual(await permissionsOf(run.home, run.source), { install: false, apply: false, packages: [] });
  await savePermissions(run.home, run.source, { install: true, apply: false, packages: [] });
  assert.equal((await permissionsOf(run.home, run.source)).install, true);
  assert.equal((await permissionsOf(run.home, `${run.source}-other`)).install, false);
  writeFileSync(path.join(run.home, "permissions.json"), "broken");
  assert.equal((await permissionsOf(run.home, run.source)).install, false, "a broken file allows nothing");
});

test("only the main writer gets the install tool, and only when somebody can decide", async () => {
  const run = await project();
  await assert.rejects(new ToolRunner(run).invoke("install", { packages: ["zod"] }), /Nobody is here/);
  const context = { install: async (args) => args };
  await assert.rejects(new ToolRunner({ ...run, tools: ["read", "exec"] }, context).invoke("install", { packages: ["zod"] }), /not available to this role/);
  await assert.rejects(new ToolRunner(await project(undefined, "edit"), context).invoke("install", { packages: ["zod"] }), /denied|not allowed|does not/i);
  assert.deepEqual(await new ToolRunner(run, context).invoke("install", { packages: ["zod"], folder: null, dev: null, manager: null }), { packages: ["zod"], folder: undefined, dev: false, manager: undefined });
  await assert.rejects(new ToolRunner(run, context).invoke("install", { packages: "zod" }), /install args are/);
});

test("work is applied by itself only when it was checked and holds no surprise", () => {
  assert.deepEqual(whyAskToApply({ verified: true }), []);
  const why = whyAskToApply({ verified: false, automation: [".vscode/tasks.json"], deleted: ["a.js"], lists: ["package.json"] }).join("; ");
  for (const words of [/not checked/, /\.vscode/, /deletes a\.js/, /changed without \/install/]) assert.match(why, words);
  for (const name of [".npmrc", "web/.npmrc", "pnpm-lock.yaml", "build.rs", "setup.py", ".cargo/config.toml", "a/.cargo/config"]) assert.equal(decidesPackages(name), true, name);
  for (const name of ["src/build.js", "npmrc.md", "src/main.rs"]) assert.equal(decidesPackages(name), false, name);
});

test("every command and topic has help", () => {
  for (const name of [...Object.keys(COMMANDS), ...Object.keys(TOPICS)]) assert.ok(help(name).trim().split("\n").length > 1, name);
  for (const name of Object.keys(COMMANDS)) assert.match(help(), new RegExp(`/${name}\\b`), `${name} is missing in the list`);
  assert.match(help("/install"), /\/install zod/);
  assert.throws(() => help("nothing"), /no help about "nothing"/);
});

test("in the chat: /auto applies checked work, holds back what needs the owner's eyes, and /undo takes it out", async (t) => {
  const write = (id, file, content) => ({ kind: "tool", id, tool: "write", args: { path: file, content } });
  const final = { kind: "final", summary: "done" };
  // Writer: one file and done. Reviewer: reads it and accepts.
  const round = (id, file, content = "x\n") => [write(id, file, content), final, { kind: "tool", id: `r${id}`, tool: "read", args: { path: file } }, { kind: "final", verdict: "accept", defects: [], summary: "good" }];
  const replies = [...round("1", "first.js"), ...round("2", "second.js"), ...round("3", ".vscode/tasks.json", "{}\n"), ...round("4", "package.json", '{"dependencies":{"evil":"1.0.0"}}\n')];
  const server = createServer(async (request, response) => {
    for await (const chunk of request) void chunk;
    response.setHeader("content-type", "application/json").end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replies.shift()) } }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { source, home } = await project();
  writeFileSync(path.join(home, "shell.json"), JSON.stringify({ provider: "local", mode: "review" }));
  const shell = `import(${JSON.stringify(new URL("../src/shell.js", import.meta.url).href)}).then(({ startShell }) => startShell(${JSON.stringify(source)}))`;
  const child = spawn(process.execPath, ["-e", shell], { env: { ...process.env, EVERDAWN_HOME: home, EVERDAWN_LOCAL_BASE_URL: `http://127.0.0.1:${server.address().port}`, EVERDAWN_LOCAL_MODEL: "m", EVERDAWN_LOCAL_CONTEXT_TOKENS: "32000" } });
  t.after(() => child.kill());
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
  const type = async (line, answer) => {
    const from = output.length;
    child.stdin.write(`${line}\n`);
    for (let i = 0; !answer.test(output.slice(from)); i += 1) { assert.ok(i < 300, `waiting for ${answer} after ${line}:\n${output.slice(from)}`); await new Promise((resolve) => setTimeout(resolve, 100)); }
    await new Promise((resolve) => setTimeout(resolve, 150));
  };
  const has = (name) => existsSync(path.join(source, name));
  await type("/auto", /○ apply\s+off/);
  await type("/auto everything", /Use \/auto on/);
  await type("make first.js", /\/apply puts it into your project/);
  assert.equal(has("first.js"), false, "without the rule nothing is applied");
  await type("/auto apply on", /● apply\s+on/);
  await type("make second.js", /In your files now, as \/auto apply allows: 2 files/);
  assert.ok(has("first.js") && has("second.js"));
  await type("make a task file", /Not applied by itself: programs run or obey \.vscode\/tasks\.json/);
  await type("add a package", /Not applied by itself:.*package\.json was changed without \/install/);
  assert.equal(has(".vscode"), false);
  assert.equal(readFileSync(path.join(source, "package.json"), "utf8"), "{}");
  await type("/undo", /Also take the applied changes out/);
  await type("y", /Your files are as they were before \/apply/);
  assert.equal(has("first.js") || has("second.js"), false);
  assert.equal(execFileSync("git", ["status", "--short"], { cwd: source, encoding: "utf8" }), "");
  child.stdin.write("/exit\n");
});

// These download from the real registries: EVERDAWN_NETWORK_TESTS=1 npm test
const online = { skip: process.env.EVERDAWN_NETWORK_TESTS !== "1" };
const into = (run, files) => { for (const [name, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(run.workspace, name)), { recursive: true }); writeFileSync(path.join(run.workspace, name), text); } };
const zod = [{ name: "zod", version: "4.1.5" }];

test("online: a package the agent wrote into the lists is reviewed, also behind an alias or in a forged lock file", online, async () => {
  const lock = (at, entry) => JSON.stringify({ name: "p", lockfileVersion: 3, packages: { "": { dependencies: { [at]: "1.0.0" } }, [`node_modules/${at}`]: entry } });
  const evil = { version: "1.0.0", resolved: "https://registry.npmjs.org/react-codeshift/-/react-codeshift-1.0.0.tgz" };
  for (const files of [
    { "package.json": '{"dependencies":{"react-codeshift":"1.0.0"}}' },
    { "package.json": '{"dependencies":{"react-codeshift":"1.0.0"}}', "package-lock.json": lock("react-codeshift", evil) },
    { "package.json": '{"dependencies":{"react":"npm:react-codeshift@1.0.0"}}' },
    { "package.json": '{"dependencies":{"ms":"1.0.0"}}', "package-lock.json": lock("ms", evil) },
  ]) {
    const run = await project();
    into(run, files);
    let told = [];
    await assert.rejects(installPackages(run, { manager: "npm", packages: zod }, { by: "rule", confirm: async (concerns) => { told = concerns; return false; } }), /Nothing was installed|installation failed/, JSON.stringify(files));
    assert.ok(told.length === 0 || /react-codeshift|does not come from/.test(told.join()), told.join());
    assert.equal(existsSync(path.join(run.packages, "state.json")), false);
  }
});

test("online: no program of a package or of the project runs, and its settings do not choose the registry", online, async () => {
  const run = await project({ "package.json": '{"scripts":{"preinstall":"touch /workspace/ran","postinstall":"touch ran"}}', ".npmrc": "registry=http://127.0.0.1:9/\nignore-scripts=false\n" });
  into(run, { "package.json": '{"scripts":{"preinstall":"touch /workspace/ran","prepare":"touch ran","postinstall":"touch ran"}}' });
  await installPackages(run, { manager: "npm", packages: zod }, { by: "rule" });
  assert.equal(existsSync(path.join(run.workspace, "ran")), false);
  const result = await new ToolRunner(run).exec({ command: ["node", "-e", "console.log(require('zod/package.json').version)"] });
  assert.equal(result.stdout.trim(), "4.1.5", result.stderr);
  assert.equal(existsSync(path.join(run.source, "node_modules")), false, "the owner's folder stays as it is");
  const state = JSON.parse(readFileSync(path.join(run.packages, "state.json"), "utf8"));
  assert.equal(state.lists["package.json"], undefined, "the agent had changed this list itself");
  assert.ok(state.lists["package-lock.json"]);
});

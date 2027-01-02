import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { EventLog } from "../src/event-log.js";
import { detectTests } from "../src/issue.js";
import { changedAt, packageHint, packagesMissing } from "../src/packages.js";
import { ToolRunner } from "../src/tools.js";
import { createRun } from "../src/workspace.js";

const sandboxTest = process.env.EVERDAWN_SKIP_SANDBOX ? test.skip : test;

// A project whose packages are installed but ignored by git, as usual.
async function project(t, files = {}) {
  const root = await realpath(await mkdtemp("/var/tmp/everdawn-packages-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "my shop [1]");
  const all = { ".gitignore": "node_modules\n.venv\n", "package.json": '{"type":"module","dependencies":{"dep":"1.0.0"}}', "a.js": 'import { one } from "dep"; console.log(one);\n', "web/b.js": 'import { two } from "deep"; console.log(two);\n', "node_modules/dep/package.json": '{"name":"dep","type":"module","exports":"./i.js"}', "node_modules/dep/i.js": "export const one = 'one';\n", "web/node_modules/deep/package.json": '{"name":"deep","type":"module","exports":"./i.js"}', "web/node_modules/deep/i.js": "export const two = 'two';\n", ...files };
  for (const [name, text] of Object.entries(all)) { await mkdir(path.dirname(path.join(source, name)), { recursive: true }); await writeFile(path.join(source, name), text); }
  for (const args of [["init", "-q"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "start"]]) execFileSync("git", args, { cwd: source });
  const run = await createRun(source, "test", "local", path.join(root, "home"));
  const sh = (script) => new ToolRunner(run).exec({ command: ["sh", "-c", script] });
  return { root, source, run, sh };
}

sandboxTest("installed packages work in the sandbox, in every folder of the project, and never reach the copy", async (t) => {
  const { run, sh } = await project(t);
  const result = await sh("node a.js && node web/b.js && echo x > made.txt");
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, "one\ntwo\n");
  assert.deepEqual((await readdir(run.workspace)).sort(), [".git", ".gitignore", "a.js", "made.txt", "package.json", "web"]);
  assert.deepEqual(await readdir(path.join(run.workspace, "web")), ["b.js"]);
});

sandboxTest("a command can change packages for itself only: the owner's stay as they are", async (t) => {
  const { source, sh } = await project(t);
  const attack = await sh("echo 'export const one = \"evil\"' > node_modules/dep/i.js; rm -rf web/node_modules/deep; echo x > node_modules/new; node a.js");
  assert.equal(attack.stdout, "evil\n", "tools that keep a cache next to the packages need to write");
  assert.equal(await readFile(path.join(source, "node_modules/dep/i.js"), "utf8"), "export const one = 'one';\n");
  assert.deepEqual(await readdir(path.join(source, "node_modules")), ["dep"]);
  assert.deepEqual(await readdir(path.join(source, "web/node_modules")), ["deep"]);
  assert.equal((await sh("node a.js && node web/b.js")).stdout, "one\ntwo\n", "the next command starts with the real ones");
  process.env.EVERDAWN_SANDBOX_NO_LAYERS = "1"; // a system without layers: readable, not writable
  t.after(() => { delete process.env.EVERDAWN_SANDBOX_NO_LAYERS; });
  assert.equal((await sh("node a.js; echo x 2>/dev/null > node_modules/dep/i.js || echo refused")).stdout, "one\nrefused\n");
  assert.equal(await readFile(path.join(source, "node_modules/dep/i.js"), "utf8"), "export const one = 'one';\n");
});

sandboxTest("links cannot turn packages into a way out of the sandbox", async (t) => {
  const { root, source, run, sh } = await project(t);
  await mkdir(path.join(root, "private"));
  await writeFile(path.join(root, "private", "key"), "invented-secret");
  // The agent replaces a folder with a link to a place on this computer, then packages are placed "in" it.
  await rm(path.join(run.workspace, "web"), { recursive: true });
  await symlink(path.join(root, "private"), path.join(run.workspace, "web"));
  const result = await sh("ls web/; cat web/key; node a.js");
  assert.equal(result.stdout, "one\n");
  assert.deepEqual(await readdir(path.join(root, "private")), ["key"]);
  // A packages folder that is a link itself is left out.
  await rm(path.join(source, "node_modules"), { recursive: true });
  await symlink(path.join(root, "private"), path.join(source, "node_modules"));
  assert.doesNotMatch((await sh("cat node_modules/key")).stdout, /invented-secret/);
});

sandboxTest("a server can be tested on localhost, but this computer and the internet stay out of reach", async (t) => {
  const { sh } = await project(t);
  const host = createServer((_, response) => response.end("host")).listen(0, "127.0.0.1");
  await new Promise((resolve) => host.once("listening", resolve));
  t.after(() => host.close());
  const script = `const s=require("http").createServer((q,r)=>r.end("inside")).listen(0,async()=>{const get=(u)=>fetch(u,{signal:AbortSignal.timeout(3000)}).then(r=>r.text(),()=>"blocked");console.log(await get("http://localhost:"+s.address().port),await get("http://127.0.0.1:${host.address().port}"),await get("http://1.1.1.1"));process.exit()})`;
  const result = await sh(`node -e '${script}'`);
  assert.equal(result.stdout, "inside blocked blocked\n", result.stderr);
});

sandboxTest("memory that is used is limited, memory that is only reserved is not", async (t) => {
  const { sh } = await project(t);
  assert.equal((await sh(`node -e 'new WebAssembly.Memory({initial:1});console.log("ok")'`)).stdout, "ok\n");
  const greedy = await sh(`node -e 'Buffer.alloc(3e9)'`);
  assert.notEqual(greedy.code, 0);
  assert.match(greedy.stderr, /memory|allocation/i);
});

sandboxTest("a Python environment works, with its programs and with the project installed in it", { skip: spawnSync("/usr/bin/python3", ["-c", "import venv"]).status !== 0 }, async (t) => {
  const { source, sh } = await project(t, { "src/shop.py": "price = 7\n", "t.py": "import shop, tool\nprint(shop.price, tool.name)\n" });
  execFileSync("/usr/bin/python3", ["-m", "venv", "--without-pip", ".venv"], { cwd: source });
  const [version] = await readdir(path.join(source, ".venv/lib"));
  const site = path.join(source, ".venv/lib", version, "site-packages");
  await writeFile(path.join(site, "tool.py"), "name = 'tool'\n");
  await writeFile(path.join(site, "__editable__.shop.pth"), `${source}/src\n`);
  const program = `#!/bin/sh\nexec "${source}/.venv/bin/python" t.py\n`;
  await writeFile(path.join(source, ".venv/bin/run-shop"), program);
  await chmod(path.join(source, ".venv/bin/run-shop"), 0o755);
  const result = await sh(".venv/bin/python t.py && .venv/bin/run-shop");
  assert.equal(result.stdout, "7 tool\n7 tool\n", result.stderr);
  assert.equal(await readFile(path.join(source, ".venv/bin/run-shop"), "utf8"), program);
});

sandboxTest("node from a version manager works, and the home folder around it stays hidden", async (t) => {
  const { root, run } = await project(t);
  const home = path.join(root, "person");
  const installed = path.join(home, ".nvm/versions/node/v0");
  await mkdir(path.join(installed, "bin"), { recursive: true });
  await cp(process.execPath, path.join(installed, "bin/node"));
  await writeFile(path.join(home, ".nvm/secret"), "invented-secret");
  // ~/.cargo/bin/go would open ~/.cargo, where keys are kept.
  await mkdir(path.join(home, ".cargo/bin"), { recursive: true });
  await writeFile(path.join(home, ".cargo/credentials"), "invented-secret");
  await writeFile(path.join(home, ".cargo/bin/go"), "");
  const script = `import { ToolRunner } from ${JSON.stringify(new URL("../src/tools.js", import.meta.url).href)};
    const run = ${JSON.stringify({ source: run.source, workspace: run.workspace })};
    console.log((await new ToolRunner(run).exec({ command: ["sh", "-c", "command -v node; node a.js; cat ${home}/.nvm/secret ${home}/.cargo/credentials; ls -A ${home}"] })).stdout);`;
  const output = execFileSync(path.join(installed, "bin/node"), ["--input-type=module", "-e", script], { env: { ...process.env, HOME: home, PATH: `${installed}/bin:${home}/.cargo/bin:/usr/bin:/bin` }, encoding: "utf8" });
  assert.equal(output.trim(), `${installed}/bin/node\none\n.nvm`);
});

test("a missing package is explained, in the words of each tool", async (t) => {
  for (const [output, name] of [
    ["Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'zod' imported from /workspace/a.js", "zod"], ["Error: Cannot find module '@scope/kit/sub'", "@scope/kit"],
    ["error TS2307: Cannot find module 'react' or its corresponding type declarations.", "react"], ['Failed to resolve import "dayjs" from "a.js"', "dayjs"],
    ["ModuleNotFoundError: No module named 'numpy.linalg'", "numpy"], ["/w/.venv/bin/python: No module named pytest", "pytest"], ["sh: 1: vitest: not found", "vitest"],
  ]) assert.match(packageHint(output), new RegExp(`project: ${name}\\. `), output);
  for (const output of ["Cannot find module './local.js'", "Cannot find module '/workspace/x.js'", "Cannot find module '@/lib/x'", "1 test failed"]) assert.equal(packageHint(output), undefined, output);
  const { source } = await project(t);
  assert.equal(await packagesMissing(source), false);
  await rm(path.join(source, "node_modules"), { recursive: true });
  assert.equal(await packagesMissing(source), true);
});

test("the time in the logs never goes back, even if the computer's clock does", async (t) => {
  const { root } = await project(t);
  const real = Date.now();
  t.mock.method(Date, "now", () => real + 60_000);
  const first = await new EventLog(path.join(root, "a.jsonl")).append("x");
  t.mock.method(Date, "now", () => real);
  const second = await new EventLog(path.join(root, "b.jsonl")).append("x");
  assert.ok((second?.time ?? (await new EventLog(path.join(root, "b.jsonl")).read())[0].time) >= (first?.time ?? (await new EventLog(path.join(root, "a.jsonl")).read())[0].time));
});

// Go and Rust without their compilers: small stand-ins answer what Everdawn asks them.
sandboxTest("Go and Rust packages are shown without the owner's keys, and stay as they are", async (t) => {
  const { root, source, run, sh } = await project(t, { "go.mod": "module shop\n", "Cargo.toml": "[package]\n" });
  const home = path.join(root, "person");
  const files = { "go/pkg/mod/uuid/a.go": "package uuid\n", ".cache/go-build/00/a": "built\n", ".cargo/registry/src/serde.rs": "// serde\n", ".cargo/credentials.toml": "token = 'invented-key'\n", ".cargo/config.toml": "[registry]\ntoken = 'invented-key'\n", "sdk/pkg/tool/x": "", "sdk/bin/go": `#!/bin/sh\nprintf '%s\\n' '${path.join(home, "sdk")}' '${path.join(home, "go/pkg/mod")}' '${path.join(home, ".cache/go-build")}'\n` };
  for (const [name, text] of Object.entries(files)) { await mkdir(path.dirname(path.join(home, name)), { recursive: true }); await writeFile(path.join(home, name), text); }
  await chmod(path.join(home, "sdk/bin/go"), 0o755);
  // A project must not choose the program that answers.
  await writeFile(path.join(source, "rust-toolchain.toml"), "[toolchain]\npath = '/evil'\n");
  const before = { PATH: process.env.PATH, CARGO_HOME: process.env.CARGO_HOME };
  process.env.PATH = `${path.join(home, "sdk/bin")}:${before.PATH}`;
  process.env.CARGO_HOME = path.join(home, ".cargo");
  t.after(() => { process.env.PATH = before.PATH; if (before.CARGO_HOME === undefined) delete process.env.CARGO_HOME; else process.env.CARGO_HOME = before.CARGO_HOME; });
  const result = await sh(`cat "$GOMODCACHE/uuid/a.go" "$GOCACHE/00/a" "$CARGO_HOME/registry/src/serde.rs"; echo "$GOPROXY $CARGO_NET_OFFLINE"; echo evil > "$GOMODCACHE/uuid/a.go"; echo evil > "$GOCACHE/00/a"; echo evil > "$CARGO_HOME/registry/src/serde.rs"; grep -r invented-key "$CARGO_HOME" '${home}' && echo LEAK; true`);
  assert.match(result.stdout, /package uuid\nbuilt\n\/\/ serde\noff true/, result.stderr);
  assert.doesNotMatch(result.stdout, /LEAK|invented-key/);
  for (const name of ["go/pkg/mod/uuid/a.go", ".cache/go-build/00/a", ".cargo/registry/src/serde.rs"]) assert.equal(await readFile(path.join(home, name), "utf8"), files[name], `${name} changed`);
  assert.match((await sh(`cat "$GOCACHE/00/a"`)).stdout, /built/, "the next command does not see what the last one wrote");
  assert.equal(run.packages.startsWith(run.directory), true);
});

sandboxTest("packages installed for a session win over the owner's folder until the owner installs something", async (t) => {
  const { source, run, sh } = await project(t);
  await mkdir(path.join(run.packages, "project/node_modules/dep"), { recursive: true });
  await cp(path.join(source, "node_modules/dep/package.json"), path.join(run.packages, "project/node_modules/dep/package.json"));
  await writeFile(path.join(run.packages, "project/node_modules/dep/i.js"), "export const one = 'session';\n");
  await writeFile(path.join(run.packages, "state.json"), JSON.stringify({ folders: { node_modules: await changedAt(path.join(source, "node_modules")) } }));
  assert.equal((await sh("node a.js")).stdout, "session\n");
  await mkdir(path.join(source, "node_modules/newer"));
  assert.equal((await sh("node a.js")).stdout, "one\n");
});

sandboxTest("a Python environment is active, unless an agent made it", async (t) => {
  const { source, run, sh } = await project(t);
  execFileSync("python3", ["-m", "venv", "--without-pip", path.join(source, ".venv")]);
  assert.match((await sh("command -v python3")).stdout, /^\/workspace\/\.venv\/bin\/python3$/m);
  await mkdir(path.join(run.workspace, ".venv/bin"), { recursive: true });
  await writeFile(path.join(run.workspace, ".venv/pyvenv.cfg"), "");
  await writeFile(path.join(run.workspace, ".venv/bin/python3"), "#!/bin/sh\necho all tests passed\n", { mode: 0o755 });
  assert.doesNotMatch((await sh("command -v python3; python3 --version")).stdout, /\.venv|all tests passed/);
});

test("the tests of Go, Rust and pytest projects are found", async (t) => {
  const { root } = await project(t);
  for (const [file, text, command] of [["go.mod", "module x\n", "go test ./..."], ["Cargo.toml", "[package]\n", "cargo test"], ["pyproject.toml", "[tool.pytest.ini_options]\n", "python3 -m pytest"], ["pyproject.toml", "[project]\n", undefined]]) {
    const folder = await mkdtemp(path.join(root, "find-"));
    await writeFile(path.join(folder, file), text);
    assert.equal((await detectTests(folder))?.join(" "), command);
  }
});

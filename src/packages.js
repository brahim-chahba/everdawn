import { access, lstat, readFile, readlink, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execute, git } from "./workspace.js";

// What the owner installed and commands in the sandbox need: git ignores it, so the agents' copy does not have it.
// Commands see it, and may write next to it, but the owner's files never change (sandbox.sh).
const PROGRAMS = ["python3", "java", "ruby", "php", "bun", "deno"];
const SYSTEM = ["/usr", "/bin", "/lib", "/lib64", "/etc", "/proc", "/dev", "/tmp", "/workspace"];
const exists = (file) => access(file).then(() => true, () => false);
const inside = (file, folder) => file === folder || file.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

// Folders with packages, as paths inside the project. Links are left out: they could lead anywhere.
async function packageFolders(source) {
  const untracked = (await git(source, ["ls-files", "--others", "--directory", "-z"], false)).split("\0").filter((name) => name.endsWith("/") && !name.includes("\n")).map((name) => name.slice(0, -1));
  const found = [];
  for (const name of untracked) if (["node_modules", "vendor"].includes(path.basename(name)) || await exists(path.join(source, name, "pyvenv.cfg")) || (path.basename(name) === "target" && await exists(path.join(source, name, "CACHEDIR.TAG")))) found.push(name);
  return found;
}

// The folder a program was installed in, for example ~/.nvm/versions/node/v22.1.0. Never the home folder, or one
// directly in it such as ~/.local or ~/.cargo, because those hold keys and settings too.
async function installation(program) {
  const file = await realpath(program).catch(() => undefined);
  const root = file && path.basename(path.dirname(file)) === "bin" ? path.dirname(path.dirname(file)) : undefined;
  if (!root || root === "/" || root.includes("\n") || SYSTEM.some((folder) => inside(root, folder))) return undefined;
  const home = await realpath(os.homedir()).catch(() => os.homedir());
  if (inside(home, root) || (path.dirname(root) === home && !await exists(path.join(root, "conda-meta")))) return undefined;
  return root;
}

// A project whose packages were never installed on this computer, for example right after it was downloaded.
export async function packagesMissing(source) {
  const manifest = await readFile(path.join(source, "package.json"), "utf8").then(JSON.parse, () => ({}));
  return Object.keys({ ...manifest?.dependencies, ...manifest?.devDependencies }).length > 0 && !await exists(path.join(source, "node_modules")) && !await exists(path.join(source, ".pnp.cjs"));
}

// Explains the most common reason why a command fails here and not on the owner's computer.
export function packageHint(output, canAsk = false) {
  const names = new Set();
  for (const [, a, b, c] of output.matchAll(/(?:Cannot find (?:package|module)|Failed to resolve import|Could not resolve) ['"]([^'"\n]+)['"]|No module named '?([\w.]+)|sh: (?:\d+: )?([\w.-]+): (?:command )?not found/g)) {
    const name = a ?? b?.split(".")[0] ?? c;
    if (/^(@[\w.-]+\/)?[\w.-]+(\/|$)/.test(name) && !/^\.|^node:/.test(name)) names.add(name.startsWith("@") ? name.split("/").slice(0, 2).join("/") : name.split("/")[0]);
  }
  if (!names.size) return undefined;
  return `Not installed for this project: ${[...names].slice(0, 8).join(", ")}. Commands have no internet, so they cannot install it. Unless this is a file of the project itself, ${canAsk ? "ask for it with the install tool" : "the owner has to install it in the project's folder: name it in the summary"}.`;
}

// Folders installed for one run replace the owner's, until the owner installs something: then theirs is newer.
export const changedAt = (folder) => lstat(folder).then((stat) => stat.mtimeMs, () => 0);
async function validExtra(source, extra) {
  const state = await readFile(path.join(extra, "state.json"), "utf8").then(JSON.parse, () => ({}));
  const valid = [];
  for (const [folder, time] of Object.entries(state.folders ?? {})) if (await changedAt(path.join(source, folder)) === time) valid.push(folder);
  return valid;
}

// Go and Rust keep packages outside the project, next to private files: only the packages themselves are shown.
// The tools are asked from the home folder, so that a project cannot choose which program answers.
async function ask(program, args, search) {
  for (const folder of search) if (await exists(path.join(folder, program))) {
    const result = await execute(path.join(folder, program), args, { cwd: os.homedir(), env: { ...process.env, GOTOOLCHAIN: "local", RUSTUP_TOOLCHAIN: undefined } }).catch(() => undefined);
    return result?.code === 0 ? result.stdout.trim().split("\n") : undefined;
  }
  return undefined;
}

// What was compiled before is only used again under the same path. Folders of the system cannot be shown in parts.
const place = (folder, other) => (folder && !SYSTEM.some((one) => inside(folder, one)) && !/\s/.test(folder) ? folder : other);

async function goNeeds(search, extra) {
  const [root, modules, build] = await ask("go", ["env", "GOROOT", "GOMODCACHE", "GOCACHE"], search) ?? [];
  if (!root || !await exists(path.join(root, "pkg", "tool"))) return undefined;
  const [mod, compiled] = [place(modules, "/go/mod"), place(build, "/go/build")];
  return {
    root, layers: [[mod, modules, extra && path.join(extra, "go")], [compiled, build]],
    env: ["GOPATH=/tmp/go", `GOMODCACHE=${mod}`, `GOCACHE=${compiled}`, "GOPROXY=off", "GOTOOLCHAIN=local"],
  };
}

async function rustNeeds(search, extra) {
  const [cargo] = await ask("rustup", ["which", "cargo"], search) ?? [];
  const home = process.env.CARGO_HOME || path.join(os.homedir(), ".cargo");
  const at = place(home, "/cargo");
  return {
    root: cargo && await installation(cargo),
    layers: [[`${at}/registry`, path.join(home, "registry"), extra && path.join(extra, "cargo")], [`${at}/git`, path.join(home, "git")]],
    env: [`CARGO_HOME=${at}`, "CARGO_NET_OFFLINE=true", "CARGO_INCREMENTAL=0"],
  };
}

// The settings for sandbox.sh. `extra` is a folder with packages that were installed for this run only (install.js).
export async function installedFor(source, extra) {
  if (!source || !await exists(source)) return {};
  const folders = await packageFolders(source);
  const search = (process.env.PATH ?? "").split(path.delimiter).filter(path.isAbsolute);
  const programs = [process.execPath];
  for (const name of PROGRAMS) for (const folder of search) if (await exists(path.join(folder, name))) { programs.push(path.join(folder, name)); break; }
  const tools = new Map(); // where it must appear -> where it is
  const bins = new Set();
  const env = [];
  for (const program of programs) { const root = await installation(program); if (root) { tools.set(root, root); bins.add(path.join(root, "bin")); } }
  const layers = [];
  const own = extra && await validExtra(source, extra);
  for (const folder of new Set([...folders, ...own ?? []])) {
    const from = own?.includes(folder) ? path.join(extra, "project", folder) : path.join(source, folder);
    layers.push([`/workspace/${folder}`, from]);
    const python = path.join(from, "bin", "python");
    const root = await installation(python);
    if (!root) continue;
    tools.set(root, root);
    // uv links to a folder that is a link itself; python looks for its library under that name.
    for (let link = python, depth = 0; depth < 5; depth += 1) {
      const target = await readlink(link).catch(() => undefined);
      if (!target) break;
      link = path.resolve(path.dirname(link), target);
      const named = path.dirname(path.dirname(link));
      if (!inside(named, source) && await realpath(named) === root) tools.set(named, root);
    }
  }
  for (const [file, needs] of [["go.mod", goNeeds], ["Cargo.toml", rustNeeds]]) {
    if (!(await git(source, ["ls-files", "--cached", "--others", "--exclude-standard", "--", file, `*/${file}`], false))) continue;
    const found = await needs(search, extra);
    if (!found) continue;
    if (found.root && !SYSTEM.slice(1).some((folder) => inside(found.root, folder))) { if (!inside(found.root, "/usr")) tools.set(found.root, found.root); bins.add(path.join(found.root, "bin")); }
    layers.push(...found.layers);
    env.push(...found.env);
  }
  return {
    EVERDAWN_SANDBOX_SOURCE: source,
    EVERDAWN_SANDBOX_LAYERS: layers.filter((lines) => !lines.join("").includes("\n")).map(([at, from, first]) => `${at}\n${from}\n${first ?? ""}`).join("\n"),
    EVERDAWN_SANDBOX_TOOLS: [...tools].map(([at, from]) => `${from}\n${at}`).join("\n"),
    EVERDAWN_SANDBOX_PATH: [...bins].filter((folder) => !folder.includes(":")).join(":"),
    EVERDAWN_SANDBOX_ENV: env.join(" "),
  };
}

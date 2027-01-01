import { access, readFile, readlink, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { git } from "./workspace.js";

// What the owner installed and commands in the sandbox need: git ignores it, so the agents' copy does not have it.
// Commands see it, and may write next to it, but the owner's files never change (sandbox.sh).
const PROGRAMS = ["node", "python3", "java", "ruby", "php", "go", "bun", "deno"];
const SYSTEM = ["/usr", "/bin", "/lib", "/lib64", "/etc", "/proc", "/dev", "/tmp", "/workspace"];
const exists = (file) => access(file).then(() => true, () => false);
const inside = (file, folder) => file === folder || file.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

// Folders with packages, as paths inside the project. Links are left out: they could lead anywhere.
async function packageFolders(source) {
  const untracked = (await git(source, ["ls-files", "--others", "--directory", "-z"], false)).split("\0").filter((name) => name.endsWith("/") && !name.includes("\n")).map((name) => name.slice(0, -1));
  const found = [];
  for (const name of untracked) if (["node_modules", "vendor"].includes(path.basename(name)) || await exists(path.join(source, name, "pyvenv.cfg"))) found.push(name);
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
export function packageHint(output) {
  const names = new Set();
  for (const [, a, b, c] of output.matchAll(/(?:Cannot find (?:package|module)|Failed to resolve import|Could not resolve) ['"]([^'"\n]+)['"]|No module named '?([\w.]+)|sh: (?:\d+: )?([\w.-]+): (?:command )?not found/g)) {
    const name = a ?? b?.split(".")[0] ?? c;
    if (/^(@[\w.-]+\/)?[\w.-]+(\/|$)/.test(name) && !/^\.|^node:/.test(name)) names.add(name.startsWith("@") ? name.split("/").slice(0, 2).join("/") : name.split("/")[0]);
  }
  if (!names.size) return undefined;
  return `Not installed for this project: ${[...names].slice(0, 8).join(", ")}. Nothing can be installed here, because commands have no internet. Unless this is a file of the project itself, the owner has to install it in the project's folder: name it in the summary.`;
}

// The settings for sandbox.sh.
export async function installedFor(source) {
  if (!source || !await exists(source)) return {};
  const folders = await packageFolders(source);
  const search = (process.env.PATH ?? "").split(path.delimiter).filter(path.isAbsolute);
  const programs = [process.execPath];
  for (const name of PROGRAMS.slice(1)) for (const folder of search) if (await exists(path.join(folder, name))) { programs.push(path.join(folder, name)); break; }
  const tools = new Map(); // where it must appear -> where it is
  const bins = new Set();
  for (const program of programs) { const root = await installation(program); if (root) { tools.set(root, root); bins.add(path.join(root, "bin")); } }
  for (const folder of folders) {
    const python = path.join(source, folder, "bin", "python");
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
  return {
    EVERDAWN_SANDBOX_SOURCE: source,
    EVERDAWN_SANDBOX_PACKAGES: folders.join("\n"),
    EVERDAWN_SANDBOX_TOOLS: [...tools].map(([at, from]) => `${from}\n${at}`).join("\n"),
    EVERDAWN_SANDBOX_PATH: [...bins].filter((folder) => !folder.includes(":")).join(":"),
  };
}

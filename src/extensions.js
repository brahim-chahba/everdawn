import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

// Extensions are untrusted until proven otherwise: the manifest is validated strictly,
// every file is pinned by digest, and only the CLI (never the agent) may register one.
const MANIFEST = "everdawn-extension.json";
const FIELDS = ["id", "version", "digest", "publisher", "source", "trust", "capabilities", "entrypoints", "requires_approval"];
const TRUST = ["untrusted", "reviewed", "trusted"];
const APPROVALS = ["filesystem.write", "filesystem.remove", "commands.exec", "network"];

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function files(root, relative = "") {
  const found = [];
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const item = path.posix.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symlinks are not allowed in extensions: ${item}`);
    if (entry.isDirectory()) { if (entry.name !== ".git") found.push(...await files(root, item)); }
    else if (item !== MANIFEST) found.push(item);
  }
  return found;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}

// Digest over every file plus the manifest itself minus its own `digest` field, so neither
// contents nor declared capabilities can change without breaking the pin.
// Returns the digest together with the exact bytes it hashed, so callers never re-read a file
// that could have changed after verification.
async function snapshot(dir) {
  const { digest, ...manifest } = JSON.parse(await readFile(path.join(dir, MANIFEST), "utf8"));
  const lines = [`${sha256(JSON.stringify(canonical(manifest)))}  ${MANIFEST}\n`];
  const contents = new Map();
  for (const file of (await files(dir)).sort()) {
    const data = await readFile(path.join(dir, file));
    contents.set(file, data);
    lines.push(`${sha256(data)}  ${file}\n`);
  }
  return { digest: `sha256:${sha256(lines.join(""))}`, contents };
}

export async function extensionDigest(dir) {
  return (await snapshot(dir)).digest;
}

function onlyKeys(value, allowed, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${name} must be an object`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`Unknown ${name === "manifest" ? "manifest field" : `${name} field`}: ${key}`);
  }
}

function strings(value = [], name) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error(`${name} must be an array of strings`);
  return value;
}

function text(value, name, pattern, hint) {
  if (typeof value !== "string" || !pattern.test(value)) throw new Error(`${name} must be ${hint}`);
  return value;
}

const SKILL_LIMIT = 32 * 1024;

const HOOKS = ["pre_plan", "pre_tool"];

// MCP servers and hooks are extension code: commands run inside the sandbox, with the verified
// extension mounted read-only at /extension.
function commandEntry(kind, name, entry) {
  onlyKeys(entry, ["command"], `entrypoints.${kind}.${name}`);
  const { command } = entry;
  if (!Array.isArray(command) || command.length === 0 || command.some((part) => typeof part !== "string" || !part)) {
    throw new Error(`entrypoints.${kind}.${name}.command must be a non-empty array of strings`);
  }
  return { command };
}

function mcpServerEntry(name, server) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("entrypoints.mcp names must be lowercase letters, digits or dashes");
  return commandEntry("mcp", name, server);
}

function hookEntry(name, hook) {
  if (!HOOKS.includes(name)) throw new Error(`entrypoints.hooks names must be one of ${HOOKS.join(", ")}`);
  return commandEntry("hooks", name, hook);
}

async function skillEntrypoint(dir, file) {
  await entrypoint(dir, file, "entrypoints.skill");
  if ((await lstat(path.join(dir, file))).size > SKILL_LIMIT) throw new Error(`entrypoints.skill exceeds ${SKILL_LIMIT} bytes`);
  return file;
}

function approvals(value) {
  const list = strings(value, "requires_approval");
  if (list.some((item) => !APPROVALS.includes(item))) throw new Error(`requires_approval entries must be one of ${APPROVALS.join(", ")}`);
  return list;
}

async function entrypoint(dir, file, name) {
  if (typeof file !== "string" || path.isAbsolute(file) || path.normalize(file).startsWith("..")) {
    throw new Error(`${name} must be a relative path inside the extension`);
  }
  const stat = await lstat(path.join(dir, file)).catch(() => null);
  if (!stat?.isFile()) throw new Error(`${name} does not exist`);
  return file;
}

async function validate(dir, manifest) {
  onlyKeys(manifest, FIELDS, "manifest");
  const capabilities = manifest.capabilities ?? {};
  onlyKeys(capabilities, ["filesystem", "commands", "network", "secrets"], "capabilities");
  const filesystem = capabilities.filesystem ?? {};
  onlyKeys(filesystem, ["read", "write"], "capabilities.filesystem");
  const network = capabilities.network ?? {};
  onlyKeys(network, ["allow"], "capabilities.network");
  const entrypoints = manifest.entrypoints ?? {};
  onlyKeys(entrypoints, ["skill", "hooks", "mcp"], "entrypoints");
  const mcp = entrypoints.mcp ?? {};
  onlyKeys(mcp, Object.keys(mcp), "entrypoints.mcp");
  const hooks = entrypoints.hooks ?? {};
  onlyKeys(hooks, Object.keys(hooks), "entrypoints.hooks");
  if (!TRUST.includes(manifest.trust)) throw new Error(`trust must be one of ${TRUST.join(", ")}`);
  return {
    id: text(manifest.id, "id", /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "a reverse-DNS name like org.example.tool"),
    version: text(manifest.version, "version", /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, "a semantic version like 1.2.3"),
    digest: text(manifest.digest, "digest", /^sha256:[0-9a-f]{64}$/, "sha256:<64 hex characters>"),
    publisher: text(manifest.publisher, "publisher", /\S/, "a non-empty string"),
    source: text(manifest.source, "source", /\S/, "a non-empty string"),
    trust: manifest.trust,
    capabilities: {
      filesystem: { read: strings(filesystem.read, "capabilities.filesystem.read"), write: strings(filesystem.write, "capabilities.filesystem.write") },
      commands: strings(capabilities.commands, "capabilities.commands"),
      network: { allow: strings(network.allow, "capabilities.network.allow") },
      secrets: strings(capabilities.secrets, "capabilities.secrets"),
    },
    entrypoints: {
      ...(entrypoints.skill === undefined ? {} : { skill: await skillEntrypoint(dir, entrypoints.skill) }),
      hooks: Object.fromEntries(Object.entries(hooks).map(([name, hook]) => [name, hookEntry(name, hook)])),
      mcp: Object.fromEntries(Object.entries(mcp).map(([name, server]) => [name, mcpServerEntry(name, server)])),
    },
    requires_approval: approvals(manifest.requires_approval),
  };
}

export async function registeredExtensions(run) {
  return (await run.log.read()).filter((event) => event.type === "extension.registered").map((event) => event.data);
}

export async function registerExtension(run, dir) {
  const root = path.resolve(dir);
  const extension = await validate(root, JSON.parse(await readFile(path.join(root, MANIFEST), "utf8")));
  const actual = await extensionDigest(root);
  if (actual !== extension.digest) throw new Error(`Extension digest mismatch for ${extension.id}: manifest ${extension.digest}, contents ${actual}`);
  const existing = (await registeredExtensions(run)).find((item) => item.id === extension.id);
  if (existing && existing.digest !== extension.digest) throw new Error(`Extension ${extension.id} is already registered with a different digest`);
  if (existing) return { ...existing, deduplicated: true };
  const record = { ...extension, path: root };
  await run.log.append("extension.registered", record);
  return record;
}

// ---- Capability scopes: an extension can only narrow what the run's profile allows. ----

function globRegex(glob) {
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === "*" && glob[index + 1] === "*") {
      if (glob[index + 2] === "/") { pattern += "(?:.*/)?"; index += 2; } else { pattern += ".*"; index += 1; }
    } else if (char === "*") pattern += "[^/]*";
    else if (char === "?") pattern += "[^/]";
    else pattern += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${pattern}$`);
}

// Tool paths are workspace-relative; manifest globs are written as `workspace/...`.
const scoped = (relative) => path.posix.normalize(path.posix.join("workspace", String(relative ?? ".").replaceAll("\\", "/"))).replace(/\/$/, "");
const matches = (globs, target) => globs.some((glob) => globRegex(glob).test(target));

// A directory-wide tool (list, search, diff, recursive remove) needs a `<dir>/**` glob covering the whole subtree.
function coversTree(globs, target) {
  const parts = target.split("/");
  const ancestors = parts.map((_, index) => parts.slice(0, index + 1).join("/"));
  return globs.some((glob) => glob.endsWith("/**") && ancestors.some((ancestor) => globRegex(glob.slice(0, -3)).test(ancestor)));
}

function checkExtension(extension, tool, args, approved) {
  const { filesystem, commands, network } = extension.capabilities;
  const needs = (action) => extension.requires_approval.includes(action) && !approved.has(action);
  const reads = { list: [args.path ?? ".", true], search: [args.path ?? ".", true], read: [args.path, false], diff: [".", true] }[tool];
  if (reads) {
    const [target, tree] = reads;
    if (!(tree ? coversTree : matches)(filesystem.read, scoped(target))) return `${target} is outside filesystem.read`;
  }
  const writes = { patch: [args.path], write: [args.path], remove: [args.path], move: [args.from, args.to] }[tool];
  if (writes) {
    for (const target of writes) {
      const tree = tool === "remove" && args.recursive === true;
      if (!(tree ? coversTree : matches)(filesystem.write, scoped(target))) return `${target} is outside filesystem.write`;
    }
    const action = tool === "remove" ? "filesystem.remove" : "filesystem.write";
    if (needs(action)) return `${action} requires explicit approval`;
  }
  if (tool === "install" && network.allow.length === 0) return "install needs the network, which is not in capabilities.network.allow";
  if (tool === "exec" || tool === "test") {
    const program = path.posix.basename(String(args.command?.[0] ?? ""));
    if (!commands.includes(program)) return `command ${program} is not in capabilities.commands`;
    if (needs("commands.exec")) return "commands.exec requires explicit approval";
    if (tool === "exec" && args.network === true) {
      // Host-level egress filtering is not enforced (matrix row 8); a non-empty allow list permits network.
      if (network.allow.length === 0) return "network is not in capabilities.network.allow";
      if (needs("network")) return "network requires explicit approval";
    }
  }
  return null;
}

// Every registered extension must allow the call (intersection), so adding one can only remove rights.
export function authorizeExtensions(extensions, tool, args = {}, context = {}) {
  if (tool === "mcp") {
    // Starting an MCP server is running a command: it must pass every extension's command scope.
    const server = findMcpServer(extensions, args.server);
    if (!server) return { allowed: false, reason: `unknown MCP server ${args.server}` };
    return authorizeExtensions(extensions, "exec", { command: server.command }, context);
  }
  const approved = new Set(context.approvals ?? []);
  for (const extension of extensions) {
    const denial = checkExtension(extension, tool, args, approved);
    if (denial) return { allowed: false, reason: `${extension.id}: ${denial}` };
  }
  return { allowed: true };
}

// ---- Skill text: re-verified against the pin, then handed to the prompt as untrusted input. ----

// The verified bytes themselves, so callers never re-read files that could change after the check.
export async function verifiedSnapshot(extension) {
  const result = await snapshot(extension.path);
  if (result.digest !== extension.digest) throw new Error(`Extension ${extension.id} changed since registration (digest mismatch); re-register it to use it`);
  return result;
}

export function findMcpServer(extensions, ref) {
  const [id, name] = String(ref ?? "").split("/");
  const extension = extensions.find((item) => item.id === id);
  const server = extension?.entrypoints.mcp?.[name];
  return server ? { extension, name, command: server.command } : null;
}

export async function loadSkills(run) {
  const skills = [];
  for (const extension of await registeredExtensions(run)) {
    if (!extension.entrypoints.skill) continue;
    const { digest, contents } = await verifiedSnapshot(extension);
    const text = contents.get(extension.entrypoints.skill).toString("utf8");
    if (Buffer.byteLength(text) > SKILL_LIMIT) throw new Error(`Extension ${extension.id} skill exceeds ${SKILL_LIMIT} bytes`);
    const { id, version, trust, source } = extension;
    skills.push({ id, version, trust, source, digest, text });
  }
  return skills;
}

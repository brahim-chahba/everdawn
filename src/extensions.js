import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

// Extensions are untrusted until proven otherwise: the manifest is validated strictly,
// every file is pinned by digest, and only the CLI (never the agent) may register one.
const MANIFEST = "everdawn-extension.json";
const FIELDS = ["id", "version", "digest", "publisher", "source", "trust", "capabilities", "entrypoints", "requires_approval"];
const TRUST = ["untrusted", "reviewed", "trusted"];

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
export async function extensionDigest(dir) {
  const { digest, ...manifest } = JSON.parse(await readFile(path.join(dir, MANIFEST), "utf8"));
  const lines = [`${sha256(JSON.stringify(canonical(manifest)))}  ${MANIFEST}\n`];
  for (const file of (await files(dir)).sort()) lines.push(`${sha256(await readFile(path.join(dir, file)))}  ${file}\n`);
  return `sha256:${sha256(lines.join(""))}`;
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
  onlyKeys(entrypoints, ["skill", "hooks"], "entrypoints");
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
      ...(entrypoints.skill === undefined ? {} : { skill: await entrypoint(dir, entrypoints.skill, "entrypoints.skill") }),
      hooks: Object.fromEntries(await Promise.all(Object.entries(hooks).map(async ([hook, file]) => [hook, await entrypoint(dir, file, `entrypoints.hooks.${hook}`)]))),
    },
    requires_approval: strings(manifest.requires_approval, "requires_approval"),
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

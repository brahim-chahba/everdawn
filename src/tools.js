import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { authorizeExtensions, findMcpServer, registeredExtensions } from "./extensions.js";
import { runHooks } from "./hooks.js";
import { callMcp } from "./mcp.js";
import { authorize } from "./policy.js";
import { addNote } from "./memory.js";
import { cutMiddle } from "./output.js";
import { installedFor, packageHint } from "./packages.js";
import { checkpoint, currentProvider, execute, git } from "./workspace.js";

const sandboxScript = fileURLToPath(new URL("./sandbox.sh", import.meta.url));
const mutating = new Set(["patch", "write", "move", "remove", "exec", "test", "checkpoint", "mcp", "remember", "install"]);
const MAX_FILES = 12;
const MAX_OUTPUT = 64 * 1024;
const ignored = new Set([".git", "node_modules"]);

async function safePath(root, relative, allowMissing = false) {
  if (typeof relative !== "string" || path.isAbsolute(relative)) throw new Error("Path must be relative");
  const rootPath = path.resolve(root);
  const target = path.resolve(rootPath, relative);
  if (target !== rootPath && !target.startsWith(`${rootPath}${path.sep}`)) throw new Error("Path escapes workspace");
  const parts = path.relative(rootPath, target).split(path.sep).filter(Boolean);
  // Host-side git runs in this workspace; .git/config can make it execute commands.
  if (parts.some((part) => part.toLowerCase() === ".git")) throw new Error(`Path targets git metadata: ${relative}`);
  let cursor = rootPath;
  for (let index = 0; index < parts.length; index += 1) {
    cursor = path.join(cursor, parts[index]);
    try {
      if ((await lstat(cursor)).isSymbolicLink()) throw new Error(`Symlink path denied: ${relative}`);
    } catch (error) {
      if (error.code === "ENOENT" && (allowMissing || index < parts.length)) break;
      throw error;
    }
  }
  return target;
}

async function walk(root, relative = ".", output = []) {
  const directory = await safePath(root, relative);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (ignored.has(entry.name) || entry.isSymbolicLink()) continue;
    const item = path.posix.join(relative.replaceAll("\\", "/"), entry.name).replace(/^\.\//, "");
    output.push({ path: item, type: entry.isDirectory() ? "directory" : "file" });
    if (entry.isDirectory()) await walk(root, item, output);
    if (output.length >= 2000) break;
  }
  return output;
}

function limited(text, max = 64 * 1024) {
  return text.length > max ? `${text.slice(0, max)}\n...[truncated]` : text;
}

export class ToolRunner {
  constructor(run, context = {}) {
    this.run = run;
    this.context = context;
  }

  // One step for the model, but every file passes the policy, extensions, hooks and log on its own.
  async readMany(paths, operationId) {
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > MAX_FILES) throw await this.refuse("read", operationId, `paths must list 1 to ${MAX_FILES} files`);
    const files = [];
    let failure;
    for (const file of paths) {
      try {
        files.push(await this.invoke("read", { path: file }, { operationId }));
      } catch (error) {
        if (error.recovery !== "failed") throw error;
        failure = error; // logged; the other files are still read
      }
    }
    if (files.length === 0) throw failure;
    return { files };
  }

  async invoke(tool, args = {}, call = {}) {
    if (tool === "read" && args.paths !== undefined) return this.readMany(args.paths, call.operationId);
    const operationId = call.operationId;
    if (mutating.has(tool) && operationId) {
      const events = await this.run.log.read();
      const request = events.find((event) => event.type === "tool.request" && event.data.operationId === operationId);
      const result = events.find((event) => event.type === "tool.result" && event.data.operationId === operationId);
      if (request && (request.data.tool !== tool || JSON.stringify(request.data.args) !== JSON.stringify(args))) {
        throw await this.refuse(tool, operationId, `Operation ID conflict: ${operationId}`);
      }
      if (result) return { ...result.data.result, deduplicated: true };
      if (request) throw await this.refuse(tool, operationId, `Operation ID has an incomplete prior attempt: ${operationId}; use a new id`);
    }
    let decision = authorize(this.run.profile, tool, args, this.context);
    // A role (reviewer) lists its tools; like extensions, the list can only narrow the profile.
    if (decision.allowed && this.run.tools && !this.run.tools.includes(tool)) decision = { allowed: false, reason: `${tool} is not available to this role` };
    const extensions = await registeredExtensions(this.run);
    if (extensions.length > 0) {
      const scoped = authorizeExtensions(extensions, tool, args, this.context);
      decision = { ...(decision.allowed ? scoped.allowed ? decision : scoped : decision), extensions: extensions.map((item) => item.id) };
      // pre_tool hooks run last and can only veto; reading the history never runs hooks.
      if (decision.allowed && tool !== "history") {
        try {
          const hooked = await runHooks(this.run, extensions, "pre_tool", { tool, args }, this.context);
          if (hooked.decision === "deny") decision = { ...decision, allowed: false, reason: hooked.reason };
        } catch (error) {
          decision = { ...decision, allowed: false, reason: error.message };
        }
      }
    }
    await this.run.log.append("policy.decision", { profile: this.run.profile, tool, operationId, ...decision });
    if (!decision.allowed) throw Object.assign(new Error(decision.reason), { recovery: "denied" });
    await this.run.log.append("tool.request", { tool, args, operationId });
    let result;
    try {
      result = await this[tool](args);
    } catch (error) {
      throw await this.refuse(tool, operationId, error.message);
    }
    await this.run.log.append("tool.result", { tool, operationId, result });
    return result;
  }

  // Logs a failure the agent may react to. Errors without `recovery` (log integrity, I/O) end the run.
  async refuse(tool, operationId, message) {
    await this.run.log.append("tool.error", { tool, operationId, error: message });
    return Object.assign(new Error(message), { recovery: "failed" });
  }

  async list(args) {
    return { entries: await walk(this.run.workspace, args.path ?? ".") };
  }

  async search(args) {
    if (typeof args.query !== "string" || !args.query) throw new Error("query is required");
    const matches = [];
    for (const entry of (await walk(this.run.workspace, args.path ?? ".")).filter((item) => item.type === "file")) {
      let text;
      try { text = await readFile(await safePath(this.run.workspace, entry.path), "utf8"); } catch { continue; }
      text.split("\n").forEach((line, index) => {
        if (line.includes(args.query) && matches.length < 200) matches.push({ path: entry.path, line: index + 1, text: line.slice(0, 500) });
      });
      if (matches.length >= 200) break;
    }
    return { matches };
  }

  async read(args) {
    const text = await readFile(await safePath(this.run.workspace, args.path), "utf8");
    const start = Math.max(1, Number(args.start ?? 1));
    const end = Math.max(start, Number(args.end ?? start + 399));
    return { path: args.path, start, end, content: text.split("\n").slice(start - 1, end).join("\n") };
  }

  async patch(args) {
    if (typeof args.old !== "string" || typeof args.new !== "string" || !args.old) throw new Error("patch requires non-empty old and string new");
    const file = await safePath(this.run.workspace, args.path);
    const text = await readFile(file, "utf8");
    const first = text.indexOf(args.old);
    if (first < 0 || text.indexOf(args.old, first + 1) >= 0) throw new Error("old text must match exactly once");
    await writeFile(file, text.replace(args.old, () => args.new));
    return { path: args.path, changed: true };
  }

  async write(args) {
    if (typeof args.content !== "string") throw new Error("content must be a string");
    const file = await safePath(this.run.workspace, args.path, true);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, args.content, { flag: args.createOnly ? "wx" : "w" });
    return { path: args.path, bytes: Buffer.byteLength(args.content) };
  }

  async move(args) {
    const from = await safePath(this.run.workspace, args.from);
    const to = await safePath(this.run.workspace, args.to, true);
    await mkdir(path.dirname(to), { recursive: true });
    await rename(from, to);
    return { from: args.from, to: args.to };
  }

  async remove(args) {
    const target = await safePath(this.run.workspace, args.path);
    if (target === this.run.workspace) throw new Error("Cannot remove workspace root");
    await rm(target, { recursive: args.recursive === true, force: false });
    return { path: args.path, removed: true };
  }

  // The AI only names packages. Whether, how and where they are installed is decided outside (shell.js, install.js).
  async install(args) {
    if (!this.context.install) throw new Error("Nobody is here to allow an installation. Name the package in your summary, so that the owner can install it");
    const packages = args.packages ?? [];
    if (!Array.isArray(packages) || packages.length > 20 || packages.some((name) => typeof name !== "string") || (args.folder != null && typeof args.folder !== "string")) throw new Error('install args are {"packages":["zod"],"folder":".","dev":false}');
    return this.context.install({ packages, folder: args.folder ?? undefined, dev: args.dev === true, manager: args.manager ?? undefined });
  }

  async exec(args, { seconds = 120 } = {}) {
    if (!Array.isArray(args.command) || args.command.length === 0 || args.command.some((part) => typeof part !== "string")) throw new Error("command must be a non-empty string array");
    const network = args.network === true ? "allow" : "deny";
    // fd 3 carries the sandbox's stop reason; empty means the sandbox failed before the command ran.
    const result = await execute("sh", [sandboxScript, this.run.workspace, network, ...args.command], {
      stdio: ["pipe", "pipe", "pipe", "pipe"], maxOutput: 1024 * 1024, env: { EVERDAWN_SANDBOX_TIMEOUT_S: String(seconds), ...process.env, ...await installedFor(this.run.source, this.run.packages) },
    });
    const stopReason = result.status.trim() || "sandbox-error";
    const hint = result.code !== 0 && packageHint(`${result.stdout}\n${result.stderr}`, Boolean(this.context?.install));
    return { code: result.code, signal: result.signal, stopReason, stdout: cutMiddle(result.stdout, MAX_OUTPUT), stderr: cutMiddle(result.stderr, MAX_OUTPUT), network, ...(hint ? { hint } : {}) };
  }

  // MCP server output is third-party data: always labelled untrusted with its origin.
  async mcp(args) {
    if (!["tools/list", "tools/call"].includes(args.method)) throw new Error("method must be tools/list or tools/call");
    const server = findMcpServer(await registeredExtensions(this.run), args.server);
    if (!server) throw new Error(`unknown MCP server ${args.server}`);
    if (args.method === "tools/call" && (typeof args.tool !== "string" || !args.tool)) throw new Error("tools/call requires a tool name");
    const params = args.method === "tools/call" ? { name: args.tool, arguments: typeof args.arguments === "string" ? JSON.parse(args.arguments) : args.arguments ?? {} } : {};
    const { result, stopReason } = await callMcp(this.run.workspace, server, args.method, params);
    return { untrusted: true, origin: `${server.extension.id}@${server.extension.version}/${server.name}`, stopReason, result };
  }

  async test(args) {
    return this.exec({ ...args, network: false });
  }

  async diff() {
    return {
      status: await git(this.run.workspace, ["status", "--short"]),
      diff: limited(await git(this.run.workspace, ["diff", "--binary", "HEAD"]), 100_000),
    };
  }

  async checkpoint(args) {
    return { checkpoint: await checkpoint(this.run, args.reason ?? "tool") };
  }

  // Agent-written notes go only to this repository's scope; global notes are the owner's alone.
  async remember(args) {
    if (!this.run.repoKey) throw new Error("This run predates memory; create a new run to use remember");
    const note = await addNote(this.run.home, this.run.repoKey, args.text, "agent", { run: this.run.id, provider: await currentProvider(this.run) });
    return { remembered: note.id, scope: "repository" };
  }

  async history(args) {
    const events = await this.run.log.read();
    return { events: events.slice(-Math.min(Number(args.limit ?? 50), 200)) };
  }
}

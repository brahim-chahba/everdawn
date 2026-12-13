import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { authorizeExtensions } from "./extensions.js";
import { withVerifiedCopy } from "./mcp.js";
import { PROFILES } from "./policy.js";

// Lifecycle hooks are extension code with one job: advise (pre_plan) or veto (pre_tool).
// They run inside the sandbox from the verified read-only copy, their workspace writes are
// discarded, and any failure blocks instead of being skipped. A hook can never grant anything.
const sandboxScript = fileURLToPath(new URL("./sandbox.sh", import.meta.url));
const OUTPUT_LIMIT = 64 * 1024;
const MESSAGE_LIMIT = 8 * 1024;
const HOOK_TIMEOUT_S = "10";

function sandboxed(workspace, extensionDir, command, input) {
  return new Promise((resolve, reject) => {
    const child = spawn("sh", [sandboxScript, workspace, "deny", ...command], {
      env: {
        ...process.env,
        EVERDAWN_SANDBOX_EXTENSION_DIR: extensionDir,
        EVERDAWN_SANDBOX_DISCARD: "1",
        EVERDAWN_SANDBOX_TIMEOUT_S: HOOK_TIMEOUT_S,
      },
      stdio: ["pipe", "pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let status = "";
    let overflow = false;
    child.stdin.on("error", () => {});
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > OUTPUT_LIMIT) { overflow = true; child.stdout.destroy(); }
    });
    child.stderr.resume();
    child.stdio[3].on("data", (chunk) => { status += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: overflow ? null : code, stdout, stopReason: status.trim() || "sandbox-error" }));
    child.stdin.end(JSON.stringify(input));
  });
}

const hooksOf = (extensions, event) => extensions.filter((item) => item.entrypoints.hooks?.[event]);

// Fail fast: a run whose hooks cannot run (profile or command scope) must not start at all.
export function assertHooksRunnable(run, extensions, context = {}) {
  const hooked = extensions.flatMap((item) => Object.values(item.entrypoints.hooks ?? {}));
  if (hooked.length === 0) return;
  if (!PROFILES[run.profile]?.has("exec")) throw new Error(`Extension hooks need a profile that allows exec (run profile: ${run.profile})`);
  for (const { command } of hooked) {
    const scope = authorizeExtensions(extensions, "exec", { command }, context);
    if (!scope.allowed) throw new Error(scope.reason);
  }
}

export async function runHooks(run, extensions, event, payload, context = {}) {
  const hooked = hooksOf(extensions, event);
  if (hooked.length === 0) return { decision: "allow", messages: [] };
  assertHooksRunnable(run, extensions, context);
  const messages = [];
  for (const extension of hooked) {
    const { command } = extension.entrypoints.hooks[event];
    const input = { event, run: { id: run.id, profile: run.profile }, ...payload };
    const output = await withVerifiedCopy(extension, (dir) => sandboxed(run.workspace, dir, command, input));
    let answer;
    try { answer = JSON.parse(output.stdout); } catch { answer = null; }
    if (output.code !== 0 || !answer || !["allow", "deny"].includes(answer.decision)) {
      await run.log.append("hook.failed", { extension: extension.id, event, code: output.code, stopReason: output.stopReason });
      throw new Error(`${extension.id} hook ${event} failed (code ${output.code}, stopReason ${output.stopReason})`);
    }
    const reason = answer.decision === "deny" ? String(answer.reason ?? "denied").slice(0, 500) : undefined;
    await run.log.append("hook.completed", { extension: extension.id, event, decision: answer.decision, stopReason: output.stopReason, ...(reason ? { reason } : {}) });
    if (reason !== undefined) return { decision: "deny", reason: `${extension.id} hook ${event}: ${reason}`, messages };
    if (typeof answer.message === "string" && answer.message) {
      const { id, version, trust, source, digest } = extension;
      messages.push({ id, version, trust, source, digest, kind: `hook:${event}`, text: answer.message.slice(0, MESSAGE_LIMIT) });
    }
  }
  return { decision: "allow", messages };
}

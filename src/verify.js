import { randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { EventLog } from "./event-log.js";
import { registeredExtensions } from "./extensions.js";
import { ToolRunner } from "./tools.js";
import { checkpoint, git } from "./workspace.js";

const REVIEW_TOOLS = ["list", "search", "read", "diff"];
const tail = (text, max = 4_000) => (text.length > max ? `[truncated]…${text.slice(-max)}` : text);

// A disposable, self-contained copy of a checkpoint. HEAD is the run's base commit, so `diff`
// shows the whole change, new files included. The caller removes it.
export async function snapshot(run, commit, label) {
  const directory = path.join(run.directory, "children", `${label}-${randomBytes(3).toString("hex")}`);
  const workspace = path.join(directory, "workspace");
  await mkdir(workspace, { recursive: true });
  const ref = `refs/everdawn/${path.basename(directory)}`;
  await git(run.workspace, ["update-ref", ref, commit]);
  try {
    await git(workspace, ["init", "--quiet"]);
    await git(workspace, ["fetch", "--quiet", "--no-tags", run.workspace, ref]);
  } finally {
    await git(run.workspace, ["update-ref", "-d", ref]);
  }
  await git(workspace, ["checkout", "--quiet", "--detach", commit]);
  await git(workspace, ["reset", "--quiet", "--mixed", run.baseHead]);
  await git(workspace, ["add", "--all", "--intent-to-add"]);
  return { directory, workspace };
}

// Same profile and extensions as the parent, narrowed to read tools: a child never gains a right.
async function reviewerRun(run, commit, provider) {
  const { directory, workspace } = await snapshot(run, commit, "review");
  const child = {
    id: path.basename(directory), home: run.home, directory, workspace,
    profile: run.profile, baseHead: run.baseHead, tools: REVIEW_TOOLS,
    log: new EventLog(path.join(directory, "events.jsonl"), { agent: "reviewer" }),
  };
  await child.log.append("run.created", { id: child.id, parent: run.id, profile: run.profile, provider, baseHead: run.baseHead });
  for (const extension of await registeredExtensions(run)) await child.log.append("extension.registered", extension);
  return child;
}

// The owner's test command decides first; only a passing (or absent) command reaches the reviewer.
// Verdicts: accept, reject (repairable), error (no verdict: never treated as acceptance).
export async function verifyRun(run, task, verify, { runAgent, provider, providerCall, budget }) {
  const commit = await checkpoint(run, "verify");
  let tests;
  if (verify.command) {
    const copy = await snapshot(run, commit, "tests");
    try {
      // Typed by the owner on the command line, so it runs whatever the profile, but always sandboxed and offline.
      const result = await new ToolRunner({ ...run, workspace: copy.workspace }).exec({ command: verify.command });
      if (result.stopReason === "sandbox-error") throw Object.assign(new Error(`Verification sandbox failed: ${tail(result.stderr, 500)}`), { fatal: true });
      tests = { command: verify.command, code: result.code, stopReason: result.stopReason };
      if (result.code !== 0) {
        return { commit, tests, verdict: "reject", source: "tests", defects: [`Verification command failed (code ${result.code}, ${result.stopReason}):\n${tail(result.stdout, 3_000)}\n${tail(result.stderr, 1_000)}`] };
      }
    } finally {
      await rm(copy.directory, { recursive: true, force: true });
    }
  }
  if (!verify.review) return { commit, tests, verdict: "accept", source: "tests", defects: [] };

  const child = await reviewerRun(run, commit, provider);
  try {
    const result = await runAgent(child, new ToolRunner(child), task, { role: "reviewer", maxSteps: 10, providerCall, budget });
    if (result.stopped) return { commit, tests, verdict: "error", source: "reviewer", reviewer: child.id, stopped: result.stopped, defects: [] };
    return { commit, tests, verdict: result.verdict, source: "reviewer", reviewer: child.id, defects: result.defects };
  } catch (error) {
    return { commit, tests, verdict: "error", source: "reviewer", reviewer: child.id, error: error.message, defects: [] };
  } finally {
    await rm(child.workspace, { recursive: true, force: true }); // its event log stays as evidence
  }
}

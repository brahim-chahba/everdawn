import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { EventLog } from "./event-log.js";
import { collector } from "./output.js";
import { assertProvider } from "./providers.js";
import { PROFILES } from "./policy.js";

export function homeDirectory() {
  return path.resolve(process.env.EVERDAWN_HOME ?? ".everdawn");
}

// `maxOutput` limits what is kept of each stream, for commands that are not trusted: its start and its end.
export function execute(command, args, { maxOutput = Infinity, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { encoding: "utf8", ...options });
    const stdout = collector(maxOutput);
    const stderr = collector(maxOutput);
    let status = "";
    child.stdout?.on("data", stdout.add);
    child.stderr?.on("data", stderr.add);
    child.stdio[3]?.on("data", (chunk) => { status += chunk; });
    child.on("error", reject);
    child.on("close", (code, signal) => resolve({ code, signal, stdout: stdout.text(), stderr: stderr.text(), status }));
  });
}

// Workspace content is untrusted. `-c` outranks repo config and is inherited by the git
// processes spawned for nested repositories, so a planted fsmonitor never runs on the host.
// Without quotePath=false git writes "caf\303\251.txt" for café.txt, a name nobody can open.
const hostGitConfig = ["-c", "core.fsmonitor=false", "-c", "core.quotePath=false"];

async function git(cwd, args, check = true, options = {}) {
  // status and diff would enter a submodule and run the filters of its workspace-controlled config; no `-c` stops that.
  const [command, ...rest] = args;
  const safe = ["status", "diff"].includes(command) ? [command, "--ignore-submodules=dirty", ...rest] : args;
  const result = await execute("git", [...hostGitConfig, ...safe], { cwd, ...options });
  if (check && result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
  return result.stdout.trimEnd();
}

function runId() {
  return `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
}

export async function loadRun(id, home = homeDirectory()) {
  const directory = path.join(home, "runs", id);
  const metadata = JSON.parse(await readFile(path.join(directory, "run.json"), "utf8"));
  return {
    ...metadata,
    home,
    directory,
    workspace: path.join(directory, "workspace"),
    packages: path.join(directory, "packages"), // installed for this run only (install.js)
    log: new EventLog(path.join(directory, "events.jsonl")),
  };
}

export async function createRun(source, profile, provider, home = homeDirectory()) {
  if (!PROFILES[profile]) throw new Error(`Unknown profile: ${profile}`);
  assertProvider(provider);
  const sourceRoot = await git(source, ["rev-parse", "--show-toplevel"]);
  const baseHead = await git(sourceRoot, ["rev-parse", "HEAD"]);
  // Fixed from the owner's repository now: the workspace's .git is reachable from the sandbox later.
  const repoKey = (await git(sourceRoot, ["rev-list", "--max-parents=0", "HEAD"])).split("\n").filter(Boolean).sort()[0];
  const id = runId();
  const directory = path.join(home, "runs", id);
  const workspace = path.join(directory, "workspace");
  await mkdir(directory, { recursive: true });
  const clone = await execute("git", ["clone", "--no-local", "--quiet", sourceRoot, workspace]);
  if (clone.code !== 0) throw new Error(clone.stderr.trim() || "git clone failed");
  await git(workspace, ["config", "user.name", "Everdawn"]);
  await git(workspace, ["config", "user.email", "everdawn@local"]);
  await writeFile(path.join(directory, "run.json"), `${JSON.stringify({ id, source: sourceRoot, profile, baseHead, repoKey }, null, 2)}\n`, { mode: 0o600 });
  const run = await loadRun(id, home);
  await run.log.append("run.created", { id, source: sourceRoot, profile, provider, baseHead });
  await checkpoint(run, "baseline");
  return run;
}

export async function currentProvider(run) {
  const events = await run.log.read();
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index].type === "provider.switch") return events[index].data.to;
    if (events[index].type === "run.created") return events[index].data.provider;
  }
  throw new Error("Run has no provider");
}

// The outer repository cannot snapshot repositories created inside the workspace
// (`git add` fails on empty ones), so checkpoints exclude them and record their paths.
async function nestedRepos(root, relative = "") {
  let entries;
  try {
    entries = await readdir(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    if (error.code === "EACCES" || error.code === "EPERM") return []; // git add skips these too
    throw error;
  }
  if (relative && entries.some((entry) => entry.name === ".git")) return [relative];
  const found = [];
  for (const entry of entries) {
    if (entry.isDirectory() && (relative || entry.name !== ".git")) found.push(...await nestedRepos(root, path.posix.join(relative, entry.name)));
  }
  return found;
}

export async function checkpoint(run, reason = "manual") {
  const oldIndex = await git(run.workspace, ["write-tree"]);
  try {
    const nested = await nestedRepos(run.workspace);
    await git(run.workspace, ["add", "-A", "--", ".", ...nested.map((repo) => `:(exclude,literal)${repo}`)]);
    const tree = await git(run.workspace, ["write-tree"]);
    const parent = await git(run.workspace, ["rev-parse", "HEAD"]);
    const commit = await git(run.workspace, ["commit-tree", tree, "-p", parent, "-m", `Everdawn checkpoint: ${reason}`]);
    const status = await git(run.workspace, ["status", "--short"]);
    await run.log.append("checkpoint.created", { commit, tree, reason, status, nestedRepos: nested });
    return commit;
  } finally {
    await git(run.workspace, ["read-tree", oldIndex]);
  }
}

export async function switchProvider(run, next) {
  assertProvider(next);
  const previous = await currentProvider(run);
  if (previous === next) return { from: previous, to: next, changed: false };
  // A helper's copy is disposable, and a checkpoint would drop new files from the diff it judges.
  const checkpointId = run.role ? undefined : await checkpoint(run, `before switch ${previous} -> ${next}`);
  await run.log.append("provider.switch", { from: previous, to: next, checkpoint: checkpointId });
  return { from: previous, to: next, checkpoint: checkpointId, changed: true };
}

export async function rollback(run, checkpointId) {
  const events = await run.log.read();
  const checkpoints = events.filter((event) => event.type === "checkpoint.created");
  const target = checkpointId
    ? checkpoints.find((event) => event.data.commit === checkpointId)
    : checkpoints[0];
  if (!target) throw new Error("Checkpoint not found");
  await git(run.workspace, ["clean", "-ffdx"]); // -ff also removes nested repositories
  await git(run.workspace, ["read-tree", "--reset", "-u", target.data.commit]);
  await git(run.workspace, ["reset", "--mixed", "HEAD"]);
  await run.log.append("rollback.completed", { checkpoint: target.data.commit });
  return target.data.commit;
}

export async function observableState(run) {
  const [events, provider, status, diff, head] = await Promise.all([
    run.log.read(),
    currentProvider(run),
    git(run.workspace, ["status", "--short"]),
    git(run.workspace, ["diff", "--binary", "HEAD"]),
    git(run.workspace, ["rev-parse", "HEAD"]),
  ]);
  const publicEvents = events.slice(-30).map(({ seq, time, type, data, hash }) => ({ seq, time, type, data, hash }));
  return {
    run: run.id,
    profile: run.profile,
    provider,
    baseHead: run.baseHead,
    head,
    status,
    diff: diff.slice(0, 100_000),
    recentEvents: publicEvents,
  };
}

export { git };

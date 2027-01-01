import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { checkpoint, git, rollback } from "./workspace.js";

// Keeps the agents' copy and the owner's project in step, so that work happens "in" the project while no command of
// an agent ever runs there. run.project and run.applied are the versions of the project and of the copy at the last
// moment they were the same; run.head is the project's commit then.

// Files that usually hold keys. New or changed ones stay out of the copy; what is committed was always in it.
const SECRETS = [".env", ".env.*", "*.pem", "*.key", "id_rsa*", "id_ed25519*"];
const treeOf = (run, commit) => git(run.workspace, ["rev-parse", `${commit}^{tree}`]);

// The project as it is on disk, without ignored files. The owner's index and object store stay as they are.
export async function projectTree(run) {
  const shared = await git(run.source, ["rev-parse", "--path-format=absolute", "--git-path", "objects"]);
  const env = { ...process.env, GIT_INDEX_FILE: path.join(run.directory, "project.index"), GIT_OBJECT_DIRECTORY: run.objects ?? path.join(run.workspace, ".git", "objects"), GIT_ALTERNATE_OBJECT_DIRECTORIES: shared };
  const home = path.relative(run.source, run.home);
  const outside = home.startsWith("..") || path.isAbsolute(home) ? [] : [`:(exclude,literal)${home}`];
  await git(run.source, ["read-tree", "-i", "-m", "HEAD"], true, { env });
  await git(run.source, ["add", "-A", "--", ".", ":(exclude).everdawn", ...outside, ...SECRETS.map((name) => `:(exclude,glob)**/${name}`)], true, { env });
  return git(run.source, ["write-tree"], true, { env });
}

async function save(run, state) {
  Object.assign(run, state);
  const { id, source, profile, baseHead, repoKey, head, project, applied } = run;
  await writeFile(path.join(run.directory, "run.json"), `${JSON.stringify({ id, source, profile, baseHead, repoKey, head, project, applied }, null, 2)}\n`, { mode: 0o600 });
}

// Brings the owner's own edits and commits into the copy. They become the new starting point, so a check never
// blames the agent for them. Returns false if finished work still waits in the copy: it must not be overwritten.
export async function takeIn(run) {
  const [project, head] = [await projectTree(run), await git(run.source, ["rev-parse", "HEAD"])];
  if (project === run.project && head === run.head) return true;
  if (run.project && await treeOf(run, await checkpoint(run, "before taking in the project")) !== run.applied) return false;
  await git(run.workspace, ["fetch", "--quiet", "--no-tags", run.source, "HEAD"]);
  const same = await treeOf(run, head) === project;
  const base = same ? head : await git(run.workspace, ["commit-tree", project, "-p", head, "-m", "Changes that were not committed yet"]);
  await git(run.workspace, ["clean", "-ffdq"]);
  await git(run.workspace, ["reset", "--quiet", "--hard", base]);
  const applied = await treeOf(run, await checkpoint(run, "baseline"));
  await save(run, { baseHead: base, head, project, applied });
  return true;
}

// Finished work that is not in the project yet: [from, to, files].
export async function waiting(run) {
  const to = await treeOf(run, await checkpoint(run, "turn"));
  const from = run.applied ?? await treeOf(run, "HEAD");
  return { from, to, files: (await git(run.workspace, ["diff", "--name-only", "--no-renames", "-z", from, to])).split("\0").filter(Boolean) };
}

// All or nothing: if the owner changed the same lines meanwhile, git refuses and no file changes.
async function putInto(run, from, to) {
  if (from === to) return;
  const before = run.project && await projectTree(run);
  await pipe(["git", "-C", run.workspace, "diff", "--binary", "--no-renames", from, to], ["git", "-C", run.source, "apply", "--whitespace=nowarn"]);
  // Edits the owner made during the work are not in the copy yet; the old value makes the next takeIn() fetch them.
  await save(run, { applied: to, ...(before && before === run.project ? { project: await projectTree(run) } : {}) });
}

export const putOut = (run, { from, to }) => putInto(run, from, to);

// Takes back everything since the owner's own last edit, in the project and in the copy.
export async function takeBack(run) {
  const start = (await run.log.read()).findLast((event) => event.type === "checkpoint.created" && event.data.reason === "baseline").data;
  if (run.applied) await putInto(run, run.applied, start.tree);
  await rollback(run, start.commit);
}

// Bytes go straight from one program to the other, so binary files survive.
function pipe(from, to) {
  return new Promise((resolve, reject) => {
    const source = spawn(from[0], from.slice(1), { stdio: ["ignore", "pipe", "ignore"] });
    const target = spawn(to[0], to.slice(1), { stdio: [source.stdout, "ignore", "pipe"] });
    let error = "";
    target.stderr.on("data", (chunk) => { error += chunk; });
    for (const child of [source, target]) child.on("error", reject);
    target.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`The changes do not fit your files as they are now: ${error.trim().split("\n")[0]}`))));
  });
}

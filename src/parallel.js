import { openRole, runRole } from "./roles.js";
import { checkpoint, git } from "./workspace.js";

const MAX_PARTS = 8;

// The planner's split. Two parts may only name the same file if one waits for the other.
export function validateParts(steps) {
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > MAX_PARTS) throw new Error(`Invalid plan: steps must be an array of 1 to ${MAX_PARTS} parts`);
  const waitsFor = []; // per part, every part that is finished before it starts
  return steps.map((step, index) => {
    const number = index + 1;
    const text = typeof step?.text === "string" ? step.text.trim() : "";
    if (!text || text.length > 4_000) throw new Error(`Invalid plan: part ${number} needs text of 1 to 4000 characters and has ${text.length}; name the documents instead of repeating them`);
    const files = step.files ?? [];
    if (!Array.isArray(files) || files.length === 0 || files.length > 30 || files.some((file) => typeof file !== "string" || !file.trim())) throw new Error(`Invalid plan: part ${number} needs "files", the files it creates or changes`);
    const after = step.after ?? [];
    if (!Array.isArray(after) || after.some((other) => !Number.isInteger(other) || other < 1 || other >= number)) throw new Error(`Invalid plan: "after" of part ${number} may only list earlier part numbers`);
    waitsFor[number] = new Set(after.flatMap((other) => [other, ...waitsFor[other]]));
    steps.slice(0, index).forEach((earlier, position) => {
      const shared = files.find((file) => earlier.files.includes(file));
      if (shared && !waitsFor[number].has(position + 1)) throw new Error(`Invalid plan: parts ${position + 1} and ${number} both change ${shared}: give the file to one part, or add ${position + 1} to "after" of part ${number}`);
    });
    return { text, files, after };
  });
}

// Brings a writer's finished files into the run's repository as one commit on top of what it started from.
async function takeOver(run, child, base, number) {
  await git(child.workspace, ["config", "user.name", "Everdawn"]);
  await git(child.workspace, ["config", "user.email", "everdawn@local"]);
  const commit = await checkpoint(child, "part");
  const { nestedRepos, tree } = (await child.log.read()).findLast((event) => event.type === "checkpoint.created").data;
  if (nestedRepos.length) throw new Error(`The part contains a git repository of its own: ${nestedRepos.join(", ")}`);
  const ref = `refs/everdawn/${child.id}`;
  await git(child.workspace, ["update-ref", ref, commit]);
  await git(run.workspace, ["fetch", "--quiet", "--no-tags", child.workspace, ref]);
  return git(run.workspace, ["commit-tree", tree, "-p", base, "-m", `Part ${number}`]);
}

// Merges without touching any file, so a conflict leaves the workspace as it was.
async function merge(run, head, commit, number) {
  const [tree, ...conflicts] = (await git(run.workspace, ["merge-tree", "--write-tree", "--name-only", "--no-messages", head, commit], false)).split("\n").filter(Boolean);
  if (!tree) throw new Error("Merging failed; parallel writers need git 2.38 or newer");
  if (conflicts.length) return { conflicts };
  const merged = await git(run.workspace, ["commit-tree", tree, "-p", head, "-m", `Everdawn: parts merged up to part ${number}`]);
  await git(run.workspace, ["read-tree", head]); // the index must know the earlier parts, or their files could not be removed
  await git(run.workspace, ["read-tree", "--reset", "-u", merged]);
  await git(run.workspace, ["reset", "--quiet", "--mixed", "HEAD"]);
  return { merged, files: (await git(run.workspace, ["diff", "--name-only", head, merged])).split("\n").filter(Boolean) };
}

// Runs the parts, at most `writers` at a time, each on its own copy of the work merged so far.
// A part that conflicts is written again, alone, on top of the merged work. What fails stays open in
// the plan for the run's own writer, which puts everything together afterwards.
export async function writeInParallel(run, task, parts, { writers, provider, ...shared }) {
  let head = await checkpoint(run, "parallel");
  const status = parts.map(() => "pending");
  const showPlan = () => run.log.append("plan.updated", { parallel: true, steps: parts.map((part, index) => ({ text: part.text.length > 280 ? `${part.text.slice(0, 280)}…` : part.text, status: status[index] === "done" ? "done" : status[index] === "in_progress" ? "in_progress" : "pending" })) });
  const running = new Map();
  let waiting = parts.map((part, index) => ({ ...part, number: index + 1 }));
  let stopped;

  const start = async (part) => {
    const child = await openRole(run, head, "writer", provider, `writer-${part.number}`);
    const base = head;
    status[part.number - 1] = "in_progress";
    await run.log.append("part.started", { part: part.number, child: child.id, text: part.text, files: part.files, after: part.after, again: part.alone === true });
    let commit;
    const work = runRole(child, task, { ...shared, part, parts, finish: async () => { commit = await takeOver(run, child, base, part.number); } });
    running.set(part.number, work.then((result) => ({ part, result, commit })));
  };

  await run.log.append("parts.started", { writers, parts: parts.map(({ text, files, after }) => ({ text, files, after })) });
  while (waiting.length || running.size) {
    if (!stopped) {
      const blocked = waiting.filter((part) => part.after.some((number) => status[number - 1] === "failed"));
      for (const part of blocked) {
        status[part.number - 1] = "failed";
        await run.log.append("part.failed", { part: part.number, error: "A part it needs was not finished" });
      }
      waiting = waiting.filter((part) => !blocked.includes(part));
      const ready = waiting.filter((part) => part.after.every((number) => status[number - 1] === "done"));
      const next = ready.some((part) => !part.alone) || running.size ? ready.filter((part) => !part.alone) : ready.slice(0, 1);
      for (const part of next.slice(0, writers - running.size)) {
        waiting = waiting.filter((other) => other !== part);
        await start(part);
      }
      await showPlan();
    }
    if (!running.size) {
      if (stopped) return { stopped };
      continue; // only blocked parts were left; the next round marks those that wait for them
    }
    const { part, result, commit } = await Promise.race(running.values());
    running.delete(part.number);
    if (result.stopped) { stopped = result.stopped; continue; }
    if (result.error) {
      status[part.number - 1] = "failed";
      await run.log.append("part.failed", { part: part.number, error: result.error });
      continue;
    }
    const outcome = await merge(run, head, commit, part.number);
    if (outcome.conflicts) {
      await run.log.append("part.conflict", { part: part.number, files: outcome.conflicts });
      status[part.number - 1] = "pending";
      waiting.push({ ...part, alone: true });
      continue;
    }
    head = outcome.merged;
    status[part.number - 1] = "done";
    await run.log.append("part.merged", { part: part.number, files: outcome.files, summary: result.summary });
  }
  if (stopped) return { stopped };
  await showPlan();
  await run.log.append("parts.finished", { merged: status.filter((item) => item === "done").length, open: status.filter((item) => item !== "done").length });
  return {};
}

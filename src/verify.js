import { rm } from "node:fs/promises";
import { openRole, runRole, snapshot } from "./roles.js";
import { withoutPassedTests } from "./output.js";
import { ToolRunner } from "./tools.js";
import { checkpoint } from "./workspace.js";

const tail = (text, max = 4_000) => (text.length > max ? `[truncated]…${text.slice(-max)}` : text);

// The critic is the model the owner chose to check the work: it does every check, and it always runs the work.
// A team keeps its two checks; otherwise the critic takes the place of the reviewer, who only reads.
export const withCritic = (options, critic) => (critic ? { ...options, verify: { ...options.verify, review: Boolean(options.verify?.test), test: true, provider: critic, testProvider: critic } } : options);

// The owner's test command decides first; only a passing (or absent) command reaches the helpers.
// Verdicts: accept (every helper agrees), reject (repairable), error (no verdict: never treated as acceptance).
export async function verifyRun(run, task, verify, { provider, testProvider = provider, ...options }) {
  const commit = await checkpoint(run, "verify");
  const { nestedRepos } = (await run.log.read()).findLast((event) => event.type === "checkpoint.created").data;
  // Checkpoints leave nested repositories out, so nobody could check what is in them.
  if (nestedRepos.length) return { commit, verdict: "reject", source: "everdawn", defects: nestedRepos.map((repo) => `${repo} contains a git repository of its own, so its files cannot be verified: remove ${repo}/.git`) };
  let tests;
  if (verify.command) {
    const copy = await snapshot(run, commit, "tests");
    try {
      // Typed by the owner on the command line, so it runs whatever the profile, but always sandboxed and offline.
      const result = await new ToolRunner({ ...run, workspace: copy.workspace }).exec({ command: verify.command }, { seconds: 300 });
      if (result.stopReason === "sandbox-error") throw new Error(`Verification sandbox failed: ${tail(result.stderr, 500)}`);
      tests = { command: verify.command, code: result.code, stopReason: result.stopReason };
      if (result.code !== 0) {
        return { commit, tests, verdict: "reject", source: "tests", defects: [`Verification command failed (code ${result.code}, ${result.stopReason}):\n${tail(withoutPassedTests(result.stdout), 3_000)}\n${tail(result.stderr, 1_000)}${result.hint ? `\n${result.hint}` : ""}`] };
      }
    } finally {
      await rm(copy.directory, { recursive: true, force: true });
    }
  }
  const children = [];
  if (verify.review) children.push(await openRole(run, commit, "reviewer", provider));
  if (verify.test) children.push(await openRole(run, commit, "tester", testProvider));
  if (children.length === 0) return { commit, tests, verdict: "accept", source: "tests", defects: [] };

  const reports = await Promise.all(children.map((child) => runRole(child, task, options)));
  const result = { commit, tests, reports: reports.map(({ role, child, verdict = "error", error, stopped }) => ({ role, child, verdict, error, stopped })) };
  const from = (list) => list.map((report) => report.role).join(" and ");
  const stopped = reports.find((report) => report.stopped);
  if (stopped) return { ...result, verdict: "error", source: stopped.role, stopped: stopped.stopped, defects: [] };
  const rejected = reports.filter((report) => report.verdict === "reject");
  if (rejected.length) {
    const defects = rejected.flatMap((report) => report.defects.map((defect) => (reports.length > 1 ? `[${report.role}] ${defect}` : defect)));
    return { ...result, verdict: "reject", source: from(rejected), defects };
  }
  const failed = reports.filter((report) => report.error);
  if (failed.length) return { ...result, verdict: "error", source: from(failed), error: failed.map((report) => report.error).join("; "), defects: [] };
  return { ...result, verdict: "accept", source: from(reports), defects: [] };
}

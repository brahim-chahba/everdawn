import { contextUsage, tokensUsed } from "./agent.js";
import { roleLogs } from "./roles.js";
import { missionState } from "./watch.js";
import { checkpoint, execute, git } from "./workspace.js";

// Files that make a server run code as soon as they are pushed, with the repository's secrets in reach.
const AUTOMATION = /^(\.github\/(workflows|actions)\/|\.gitlab-ci\.yml$|\.circleci\/|Jenkinsfile$|azure-pipelines\.yml$)/i;

// Files that a program on the owner's computer runs or obeys by itself: when an editor opens the folder, an
// agent starts, or git commits. Writing one is how an agent gets out of a sandbox.
const SELF_STARTING = /(^|\/)(\.(claude|codex|cursor|gemini|agents|vscode|idea|devcontainer|husky|githooks)(\/|$)|\.(mcp\.json|envrc|cursorrules|pre-commit-config\.yaml|gitmodules)$|(CLAUDE(\.local)?|AGENTS(\.override)?|GEMINI)\.md$|\.?lefthook(-local)?\.(ya?ml|toml|json)$)/i;

export const selfStarting = (files) => files.filter((file) => AUTOMATION.test(file) || SELF_STARTING.test(file));

// Model text must not notify people or close other issues when it lands on GitHub.
const harmless = (text) => String(text ?? "").replace(/@(?=[\w-])/g, "@\u200b").replace(/#(?=\d)/g, "#\u200b");

export async function gh(args, options = {}) {
  let result;
  try { result = await execute("gh", args, options); } catch (error) {
    if (error.code === "ENOENT") throw new Error("This needs GitHub's command line tool: https://cli.github.com");
    throw error;
  }
  if (result.code !== 0) throw new Error(result.stderr.trim().split("\n")[0] || `gh ${args[0]} failed`);
  return result.stdout.trim();
}

const lastTask = (events) => events.slice(Math.max(0, events.findLastIndex((event) => event.type === "run.started")));

// The proof comes from the event log, not from what a model says about itself.
function description(run, events, helpers, { issue, files, stat }) {
  const own = lastTask(events);
  const mine = helpers.filter((helper) => helper.events[0].time >= own[0].time);
  const check = own.findLast((event) => event.type === "verification.completed").data;
  const all = [...own, ...mine.flatMap((helper) => helper.events)];
  const { allowed, refused } = missionState(events, helpers).guard;
  const parts = own.filter((event) => event.type === "part.merged").length;
  const repairs = own.filter((event) => event.type === "verification.completed" && event.data.verdict === "reject").length;
  const summary = own.findLast((event) => event.type === "run.completed").data.summary;
  return [
    issue?.number && issue.url ? `Fixes #${issue.number}\n` : "",
    "## What changed\n",
    harmless(summary).split("\n").map((line) => `> ${line}`).join("\n"),
    "\n_Written by the agent. The evidence below was recorded by Everdawn._\n",
    "```", stat, "```\n",
    "## Evidence\n",
    "| Check | Result |", "|---|---|",
    ...(check.tests ? [`| \`${check.tests.command.join(" ")}\` | ${check.tests.code === 0 ? "passed" : "failed"}, on a clean copy without internet |`] : []),
    ...(check.reports ?? []).map((report) => `| Independent ${report.role} | ${report.verdict}ed |`),
    `| Sent back for repair | ${repairs} time${repairs === 1 ? "" : "s"} |`,
    ...(parts ? [`| Written in parallel | ${parts} parts |`] : []),
    `| Actions checked by the policy | ${allowed + refused.length}, ${refused.length} refused |`,
    `| Tokens | ${tokensUsed(all).tokensUsed.toLocaleString("en")} |`,
    `| Models | ${[...new Set(all.map((event) => event.data.provider).filter(Boolean))].join(", ")} |`,
    `\nEverdawn run \`${run.id}\`, ${contextUsage(own).calls} calls by the main writer. Log sealed at entry ${events.length}: \`${events.at(-1).hash.slice(0, 16)}\`.`,
    `\nA person should read ${files.length === 1 ? "this file" : `these ${files.length} files`} before merging.`,
  ].filter((line) => line !== "").join("\n");
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

// Puts a run's result into the owner's repository as a new branch; no file or existing branch there changes.
// With `pr` the branch is pushed and a pull request opened, which only verified work may do.
export async function deliver(run, { branch, pr = false, issue, title } = {}) {
  const events = await run.log.read();
  const own = lastTask(events);
  const done = own.findLast((event) => event.type === "run.completed");
  const checked = done?.data.verified === true ? own.findLast((event) => event.type === "verification.completed").data : null;
  if (pr && !checked) throw new Error("Only work that passed its checks can become a pull request");
  // Exactly the version that was checked, whatever happened in the workspace since.
  const commit = checked?.commit ?? await checkpoint(run, "deliver");
  const files = (await git(run.workspace, ["diff", "--name-only", "--no-renames", "-z", run.baseHead, commit])).split("\0").filter(Boolean);
  if (!files.length) throw new Error("There is nothing to deliver: no file changed");
  const automation = selfStarting(files);
  if (pr && automation.length) throw new Error(`This change edits automation that programs run or obey by themselves (${automation.map((file) => JSON.stringify(file)).join(", ")}). Read it, then push the branch yourself`);
  const heading = (title ?? issue?.title ?? own[0]?.data.title ?? own[0]?.data.task ?? "Change by Everdawn").replace(/\s+/g, " ").slice(0, 70);
  const name = branch ?? `everdawn/${[issue?.number, slug(heading) || run.id].filter(Boolean).join("-")}`;
  const existing = await git(run.source, ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`], false);
  const tree = await git(run.workspace, ["rev-parse", `${commit}^{tree}`]);
  // The same work may be delivered twice: first as a branch, then as a pull request.
  if (existing && await git(run.source, ["rev-parse", `${existing}^{tree}`]) !== tree) throw new Error(`Branch ${name} exists already with other content; choose another name`);

  const ref = `refs/everdawn/${run.id}`;
  await git(run.workspace, ["update-ref", ref, commit]);
  let made = existing;
  if (!existing) try {
    await git(run.source, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", run.workspace, `${ref}:${ref}`]);
    const identity = await git(run.source, ["config", "user.email"], false) ? [] : ["-c", "user.name=Everdawn", "-c", "user.email=everdawn@local"];
    made = await git(run.source, [...identity, "commit-tree", `${ref}^{tree}`, "-p", run.baseHead, "-m", heading, "-m", `Everdawn run ${run.id}${checked ? "" : " (not verified)"}`]);
    await git(run.source, ["branch", name, made]);
  } finally {
    await git(run.workspace, ["update-ref", "-d", ref], false);
    await git(run.source, ["update-ref", "-d", ref], false);
  }
  const result = { branch: name, commit: made, verified: Boolean(checked), files, ...(automation.length ? { automation } : {}) };
  if (checked) {
    const stat = await git(run.workspace, ["diff", "--stat", run.baseHead, commit]);
    result.title = heading;
    result.body = description(run, events, await roleLogs(run), { issue, files, stat });
  }
  if (pr) {
    await git(run.source, ["push", "--quiet", "origin", `refs/heads/${name}`]);
    result.url = (await gh(["pr", "create", "--head", name, "--title", heading, "--body", result.body], { cwd: run.source })).split("\n").at(-1);
  }
  await run.log.append("run.delivered", { branch: name, commit: made, url: result.url });
  return result;
}

#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { loadEnvFile } from "node:process";
import { contextUsage, runAgent, tokensUsed } from "./agent.js";
import { withLock } from "./lock.js";
import { extensionDigest, registerExtension } from "./extensions.js";
import { addNote, loadMemory, removeNote, repoKey } from "./memory.js";
import { checkCorpus, evaluate, evaluateReviewer } from "./eval.js";
import { checkProviderHealth } from "./provider-health.js";
import { assertProvider, login } from "./providers.js";
import { roleLogs } from "./roles.js";
import { compareReports } from "./scorecard.js";
import { deliver } from "./deliver.js";
import { detectTests, issueTask, loadIssue } from "./issue.js";
import { help } from "./help.js";
import { follow, perform, startShell } from "./shell.js";
import { ToolRunner } from "./tools.js";
import { withCritic } from "./verify.js";
import { serveWatch } from "./watch.js";
import { createRun, homeDirectory, loadRun, observableState, rollback, switchProvider } from "./workspace.js";

// A clone keeps its settings, logins and runs in its own folder. npm replaces the folder of an installed Everdawn
// on every update, so there they live in ~/.everdawn.
const ROOT = path.resolve(import.meta.dirname, "..");
const clone = existsSync(path.join(ROOT, ".git"));
const defaultHome = path.join(clone ? ROOT : homedir(), ".everdawn");

try {
  loadEnvFile(path.join(clone ? ROOT : process.env.EVERDAWN_HOME || defaultHome, ".env"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

// Never the current folder: a hostile project could bring its own .everdawn with a login that sends everything to its server.
process.env.EVERDAWN_HOME ||= defaultHome;

function option(args, name, fallback) {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1];
}

const flags = new Set(["--approve-network", "--global", "--live", "--live-output", "--no-review", "--pr", "--team"]);

const HELPERS = ["--critic", "--parallel", "--verify", "--no-review", "--plan-provider", "--verify-provider", "--test-provider"];
const LIMITS = ["--max-steps", "--max-tokens", "--max-seconds"];
const OPTIONS = {
  open: [], join: [], login: [], runs: [], extension: [], status: [], switch: [], rollback: [],
  create: ["--profile", "--provider"],
  health: ["--workspace"],
  watch: ["--port", "--host"],
  issue: ["--repo", "--provider", "--branch", "--pr", "--team", ...HELPERS, ...LIMITS],
  run: ["--team", "--live-output", ...HELPERS, ...LIMITS],
  deliver: ["--branch", "--pr"],
  tool: ["--operation-id", "--approve-network", "--approve"],
  history: ["--limit"],
  memory: ["--global", "--repo"],
  eval: ["--live", "--set", "--task", "--provider", "--mode", "--repeat", "--max-tokens", "--concurrency", "--resume", "--role", ...HELPERS.filter((name) => name.endsWith("-provider"))],
};

// A mistyped option must never be ignored: it could be the one that sets the rights or the token limit.
function checkOptions(command, args) {
  if (!Object.hasOwn(OPTIONS, command)) return;
  const known = OPTIONS[command];
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (!name.startsWith("--")) continue;
    if (!known.includes(name)) throw new Error(`Unknown option for ${command}: ${name}. ${known.length ? `It takes ${known.join(", ")}` : "It takes no options"}`);
    if (flags.has(name)) continue;
    index += 1;
    if (args[index] === undefined || args[index].startsWith("--")) throw new Error(`${name} needs a value`);
  }
}

function positional(args) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index].startsWith("--")) index += flags.has(args[index]) ? 0 : 1;
    else values.push(args[index]);
  }
  return values;
}

function count(args, name) {
  const text = option(args, name);
  if (text === undefined && !args.includes(name)) return undefined;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive whole number`);
  return value;
}

function providerOption(args, name) {
  if (!args.includes(name)) return undefined;
  const provider = option(args, name);
  assertProvider(provider);
  return provider;
}

// Which helpers work around the writer: --verify adds the owner's tests and a reviewer, --team adds a
// planner, a reviewer and a tester. --critic names the model that does the checking.
function helpers(args) {
  const critic = providerOption(args, "--critic");
  const other = critic && ["--verify-provider", "--test-provider", "--no-review"].find((name) => args.includes(name));
  if (other) throw new Error(`--critic already decides who checks; leave out ${other}`);
  return withCritic(checks(args), critic);
}

function checks(args) {
  const team = args.includes("--team");
  const parallel = count(args, "--parallel");
  if (parallel && (parallel < 2 || parallel > 4)) throw new Error("--parallel takes 2 to 4 writers");
  if (!team && ["--plan-provider", "--test-provider"].some((name) => args.includes(name)) && !(parallel && !args.includes("--test-provider"))) throw new Error("--plan-provider and --test-provider need --team");
  if (team && args.includes("--no-review")) throw new Error("--team always reviews; leave out --no-review");
  const [plan, review, test] = ["--plan-provider", "--verify-provider", "--test-provider"].map((name) => providerOption(args, name));
  let command;
  if (args.includes("--verify")) {
    // A JSON array, so nothing is ever passed through a shell.
    try { command = JSON.parse(option(args, "--verify")); } catch { command = null; }
    if (!Array.isArray(command) || command.length === 0 || command.some((part) => typeof part !== "string")) throw new Error(`--verify needs a JSON array such as '["npm","test"]'`);
  } else if (!team) {
    if (review || args.includes("--no-review")) throw new Error("--verify-provider and --no-review need --verify or --team");
    return parallel ? { plan: { provider: plan }, parallel } : {};
  }
  return {
    ...(team || parallel ? { plan: { provider: plan }, parallel } : {}),
    verify: { command, review: !args.includes("--no-review"), test: team, provider: review, testProvider: test },
  };
}

function output(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function usage() {
  return `Everdawn\n\nWithout a command, in a terminal: talk to Everdawn about the project you are in.\n\nCommands:\n  help [topic|command]    how to use Everdawn: start, safety, packages, permissions, problems, install …\n  open <owner/name|address|folder>    talk to Everdawn about that project; downloads it from GitHub if needed\n  join [owner/name|address|folder]    join the team (hive) of a project, each with your own AI\n  issue <address|number|file.md> [--repo path] [--provider name[:model]] [--critic name[:model]] [--parallel N] [--verify '["npm","test"]'] [--pr]\n      solve an issue with the whole team and put the result on a branch; --pr also pushes it and opens a pull request\n  deliver <run-id> [--branch name] [--pr]    put a finished run on a new branch of your project\n  create <git-repo> [--profile read-only|edit|test|network-approved] [--provider name[:model]]\n      names: codex, claude, cloud, groq, local; for example claude:claude-sonnet-5-5\n  doctor    check that this computer can run Everdawn and its sandbox\n  login [claude|codex]    sign in; claude if you name none\n  health <provider[:model]> [--workspace path]\n  run <run-id> <task> [--max-steps N] [--max-tokens N] [--max-seconds N]\n      [--verify '["npm","test"]' [--verify-provider name[:model]] [--no-review]]\n      [--critic name[:model]]    this model checks the finished work by running it; works with all options below\n      [--team [--plan-provider …] [--verify-provider …] [--test-provider …]]    planner, one writer, reviewer and tester\n      [--parallel 2-4]    split the work over several writers and merge it; also with --team or --verify\n      [--live-output]    show what every agent does while they work\n  switch <run-id> <provider[:model]>\n  tool <run-id> <tool> '<json-args>' [--operation-id ID] [--approve-network] [--approve action,...]\n  status <run-id>\n  history <run-id> [--limit N]\n  rollback <run-id> [checkpoint]\n  runs\n  watch [--port N] [--host address]    Mission Control: follow the runs in a browser, read-only\n  extension digest <dir>\n  extension add <run-id> <dir>\n  memory list [--repo path]\n  memory add <text> [--global] [--repo path]\n  memory rm <note-id> [--global] [--repo path]\n  eval [--set core|hard|large|expert|attack] [--task id,...]     check the tasks, no model\n  eval --live --provider name[:model] --max-tokens N [--mode baseline|recover|verified|team] [--repeat N] [--set core|hard|large|expert] [--task id,...] [--verify-provider name[:model]] [--concurrency N]\n  eval --live --resume report.json --max-tokens N    run only the attempts that are missing\n  eval review --provider name[:model] --max-tokens N [--role reviewer|tester] [--set hard|large] [--repeat N] [--concurrency N]    does this checker catch known bugs?\n  eval compare a.json b.json\n`;
}

async function main(argv) {
  const command = argv[0];
  const args = argv.slice(1);
  const values = positional(args);
  if (!command && process.stdin.isTTY && process.stdout.isTTY) return startShell();
  if (!command || command === "help" || command === "--help") {
    if (command === "help" && values[0]) { process.stdout.write(`${help(values[0])}\n`); return; }
    process.stdout.write(usage());
    return;
  }
  checkOptions(command, args);
  if (command === "open") {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("open needs a terminal");
    if (!values[0]) throw new Error("Name a project: open owner/name, its address on GitHub or a folder");
    return startShell(values[0]);
  }
  if (command === "join") {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("join needs a terminal");
    return startShell(values[0], "/hive join");
  }
  if (command === "create") {
    const run = await createRun(path.resolve(values[0] ?? "."), option(args, "--profile", "edit"), option(args, "--provider", "codex"));
    output({ id: run.id, workspace: run.workspace, profile: run.profile });
    return;
  }
  if (command === "doctor") {
    process.exitCode = spawnSync("sh", [path.join(ROOT, "scripts", "doctor.sh")], { stdio: "inherit" }).status ?? 1;
    return;
  }
  if (command === "login") {
    process.exitCode = await login(values[0] ?? "claude");
    return;
  }
  if (command === "health") {
    const health = await checkProviderHealth(values[0], path.resolve(option(args, "--workspace", ".")));
    output(health);
    if (!health.ok) process.exitCode = 1;
    return;
  }
  if (command === "runs") {
    let ids = [];
    try { ids = await readdir(path.join(homeDirectory(), "runs")); } catch (error) { if (error.code !== "ENOENT") throw error; }
    output({ runs: ids.sort() });
    return;
  }
  if (command === "watch") {
    const { port, host } = await serveWatch({ port: count(args, "--port") ?? 4173, host: option(args, "--host", "127.0.0.1") });
    process.stdout.write(`Mission Control: http://localhost:${port}${host === "127.0.0.1" ? "" : ` (listening on ${host})`}\nCtrl+C stops it; the agents are not affected.\n`);
    return;
  }
  if (command === "issue") {
    const provider = providerOption(args, "--provider") ?? process.env.EVERDAWN_PROVIDER ?? "claude:claude-haiku-5-5";
    const { issue, repo } = await loadIssue(values[0], { home: homeDirectory(), repo: option(args, "--repo") });
    const options = helpers(["--team", ...args]);
    options.verify.command ??= await detectTests(repo);
    const run = await createRun(repo, "test", provider);
    process.stdout.write(`Issue${issue.number ? ` #${issue.number}` : ""}: ${issue.title}\nRun: ${run.id}\n\n`);
    const result = await perform(run, issueTask(issue), { title: issue.title, maxSteps: count(args, "--max-steps") ?? 30, maxTokens: count(args, "--max-tokens"), maxSeconds: count(args, "--max-seconds"), ...options });
    if (!result.verified) { output(result); process.exitCode = 1; return; }
    const delivered = await deliver(run, { issue, branch: option(args, "--branch"), pr: args.includes("--pr") });
    const text = path.join(run.directory, "pull-request.md");
    writeFileSync(text, `# ${delivered.title}\n\n${delivered.body}\n`);
    output({ verified: true, run: run.id, branch: delivered.branch, files: delivered.files, automation: delivered.automation, pullRequest: delivered.url ?? text });
    return;
  }
  // Registering extensions is a human CLI action only; the agent's tool surface has no such tool.
  if (command === "extension" && values[0] === "digest") {
    output({ digest: await extensionDigest(path.resolve(values[1] ?? ".")) });
    return;
  }
  if (command === "extension" && values[0] === "add") {
    output(await registerExtension(await loadRun(values[1]), values[2] ?? "."));
    return;
  }
  // Memory is managed by the owner here; the only agent path is the repository-scoped `remember` tool.
  if (command === "memory") {
    const key = await repoKey(path.resolve(option(args, "--repo", ".")));
    const scope = args.includes("--global") ? "global" : key;
    if (values[0] === "list") output({ repoKey: key, ...await loadMemory(homeDirectory(), key) });
    else if (values[0] === "add") output(await addNote(homeDirectory(), scope, values.slice(1).join(" "), "owner"));
    else if (values[0] === "rm") output(await removeNote(homeDirectory(), scope, values[1]));
    else throw new Error("memory needs list, add or rm");
    return;
  }
  if (command === "eval" && values[0] === "compare") {
    if (values.length !== 3) throw new Error("eval compare needs two report files");
    const [a, b] = await Promise.all(values.slice(1).map(async (file) => JSON.parse(await readFile(file, "utf8"))));
    output(compareReports(a, b));
    return;
  }
  if (command === "eval") {
    if (["--plan-provider", "--test-provider"].some((name) => args.includes(name))) throw new Error("--plan-provider and --test-provider work with run --team only");
    // A home of its own: global memory and routing rules must not change the measurement.
    const directory = path.join(homeDirectory(), "evals", new Date().toISOString().replace(/[:.]/g, "-"));
    const tasks = option(args, "--task")?.split(",").filter(Boolean);
    const set = option(args, "--set", "core");
    const file = path.join(directory, "report.json");
    const save = (value) => {
      mkdirSync(directory, { recursive: true });
      writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
    };
    let report;
    if (values[0] === "review") {
      const provider = option(args, "--provider");
      assertProvider(provider);
      report = await evaluateReviewer({ home: directory, provider, repeat: count(args, "--repeat"), maxTokens: count(args, "--max-tokens"), tasks, set: option(args, "--set", "hard"), role: option(args, "--role", "reviewer"), concurrency: count(args, "--concurrency") });
    } else if (args.includes("--live")) {
      const previous = option(args, "--resume");
      const resume = previous && JSON.parse(await readFile(previous, "utf8"));
      process.stderr.write(`Saved after every attempt; continue with --resume ${file}\n`);
      const plan = resume ?? {
        provider: option(args, "--provider"), mode: option(args, "--mode", "recover"), repeat: count(args, "--repeat") ?? 1,
        verifyProvider: option(args, "--verify-provider"), tasks, set,
      };
      assertProvider(plan.provider);
      if (plan.verifyProvider) assertProvider(plan.verifyProvider);
      const maxTokens = count(args, "--max-tokens");
      if (!maxTokens) throw new Error("A live evaluation needs a total token cap: --max-tokens N");
      report = await evaluate({ home: directory, save, maxTokens, resume, concurrency: count(args, "--concurrency"), provider: plan.provider, mode: plan.mode, repeat: plan.repeat, verifyProvider: plan.verifyProvider, tasks: plan.tasks, set: plan.set });
      if (report.aborted) process.exitCode = 1;
    } else {
      report = await checkCorpus({ home: directory, tasks, set });
      if (!report.ok) process.exitCode = 1;
    }
    save(report);
    output({ ...report, report: file });
    return;
  }
  const run = await loadRun(values[0]);
  // Approvals come only from a human typing a single `tool` command; `run` (the agent loop) never gets any.
  const context = {
    approveNetwork: command === "tool" && args.includes("--approve-network"),
    approvals: command === "tool" ? (option(args, "--approve", "") ?? "").split(",").filter(Boolean) : [],
  };
  const tools = new ToolRunner(run, context);
  // One writer per run: a second command that could change the workspace is refused at once, not queued.
  const reading = ["status", "history"].includes(command) || (command === "tool" && ["list", "search", "read", "diff", "history"].includes(values[1]));
  const act = () => runCommand(command, { run, tools, values, args });
  await (reading ? act() : withLock(path.join(run.directory, "writer.lock"), act, { wait: 0, purpose: "This run" }));
}

async function runCommand(command, { run, tools, values, args }) {
  if (command === "switch") output(await switchProvider(run, values[1]));
  else if (command === "tool") output(await tools.invoke(values[1], JSON.parse(values[2] ?? "{}"), { operationId: option(args, "--operation-id") }));
  else if (command === "run") {
    const work = runAgent(run, tools, values.slice(1).join(" "), {
      maxSteps: count(args, "--max-steps"),
      maxTokens: count(args, "--max-tokens"),
      maxSeconds: count(args, "--max-seconds"),
      ...helpers(args),
    });
    const result = args.includes("--live-output") ? await follow(run, work) : await work;
    output(result);
    if (result.stopped) process.exitCode = 1;
  }
  else if (command === "status") {
    const agents = (await roleLogs(run)).map(({ id, agent, events }) => ({ id, agent, ...tokensUsed(events) }));
    output({ ...await observableState(run), context: contextUsage(await run.log.read()), ...(agents.length ? { agents } : {}) });
  }
  else if (command === "deliver") output(await deliver(run, { branch: option(args, "--branch"), pr: args.includes("--pr") }));
  else if (command === "history") output(await tools.invoke("history", { limit: Number(option(args, "--limit", 50)) }));
  else if (command === "rollback") output({ checkpoint: await rollback(run, values[1]) });
  else throw new Error(`Unknown command: ${command}`);
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${JSON.stringify({ error: error.message })}\n`);
  process.exitCode = 1;
});

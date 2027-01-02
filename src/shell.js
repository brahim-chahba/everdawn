import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { runAgent } from "./agent.js";
import { deliver, selfStarting } from "./deliver.js";
import { COMMANDS, help, TOPICS } from "./help.js";
import { HIVE_VALUES, hiveChat } from "./hive-chat.js";
import { forgetPackages, isList, OWNER_COMMAND, parseInstall, requestInstall } from "./install.js";
import { createProject, detectTests, issueTask, loadIssue, openProject } from "./issue.js";
import { withLock } from "./lock.js";
import { packagesMissing } from "./packages.js";
import { decidesPackages, PERMISSIONS, permissionsOf, savePermissions, whyAskToApply } from "./permissions.js";
import { assertProvider, login, parseProvider } from "./providers.js";
import { openRole, roleLogs } from "./roles.js";
import { c, clean, sunrise, wrap } from "./screen.js";
import { ToolRunner } from "./tools.js";
import { withCritic } from "./verify.js";
import { listRuns, missionState, reason, sentence, serveWatch } from "./watch.js";
import { checkpoint, createRun, currentProvider, git, homeDirectory, loadRun, rollback, switchProvider } from "./workspace.js";

// The ways of working, from the cheapest to the most thorough.
export const MODES = {
  solo: { text: "one agent, no check", options: () => ({}) },
  review: { text: "one agent, then your tests and a fresh reviewer", options: (command) => ({ verify: { command, review: true } }) },
  team: { text: "planner, writer, then reviewer and tester", options: (command) => ({ plan: {}, verify: { command, review: true, test: true } }) },
  parallel: { text: "the work is split over up to 3 writers, then merged, reviewed and tested", options: (command) => ({ plan: {}, parallel: 3, maxSteps: 40, verify: { command, review: true, test: true } }) },
};
const PHASES = { waiting: "Starting", planning: "Planning", writing: "Writing", combining: "Putting the parts together", checking: "Checking", repairing: "Repairing" };
const COLOURS = { planner: c.light, reviewer: c.good, tester: c.warn, everdawn: c.deep, you: c.dim };
const named = (agent) => agent.replace("-", " ").replace(/^./, (letter) => letter.toUpperCase());
const TONES = { accept: c.good, reject: c.bad, refused: c.bad, warn: c.warn, plan: c.light };
const minutes = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const clip = (text, max) => (text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text);
const say = (text = "") => process.stdout.write(`${text}\n`);

let question; // the one the owner is answering while agents work; the moving line waits for it

// Prints what every agent does as its event log grows, with one moving line below, until `work` ends.
export async function follow(run, work) {
  const live = Boolean(process.stdout.isTTY);
  const seen = new Map([[run.id, (await run.log.read()).length], ...(await roleLogs(run)).map(({ id, events }) => [id, events.length])]);
  const startedAt = Date.now();
  let state = { phase: "waiting", agents: [], tokens: 0 };
  let finished = false;
  let turn = 0;
  const wipe = () => { if (live) process.stdout.write("\r\x1b[2K"); };
  const update = async () => {
    const [events, helpers] = [await run.log.read(), await roleLogs(run)];
    const lines = [];
    for (const { id, agent, events: list } of [{ id: run.id, agent: run.role ?? "writer", events }, ...helpers]) {
      for (const event of list.slice(seen.get(id) ?? 0)) {
        const line = sentence(event);
        const own = id === run.id && /^(run\.(started|stopped|delivered)|verification|planning|part|provider\.switch)/.test(event.type);
        if (line && event.type !== "run.started") lines.push({ time: event.time, agent: own ? "everdawn" : agent, line });
      }
      seen.set(id, list.length);
    }
    wipe();
    lines.sort((a, b) => a.time.localeCompare(b.time));
    for (const { agent, line: [kind, text] } of lines) say(`  ${(COLOURS[agent] ?? c.sky)(named(agent).padEnd(9))} ${(TONES[kind] ?? String)(clip(clean(text), (process.stdout.columns ?? 100) - 13))}`);
    state = missionState(events, helpers, true);
  };
  const spin = () => {
    if (!live) return;
    turn += 1;
    const busy = state.agents.filter(({ status }) => ["thinking", "acting"].includes(status)).map(({ role }) => named(role)).join(", ");
    const text = [PHASES[state.phase] ?? "Finishing", busy, minutes(Date.now() - startedAt), `${Math.round(state.tokens / 1000)}k tokens`, "Ctrl+C stops"].filter(Boolean).join("  ·  ");
    process.stdout.write(`\r\x1b[2K  ${c.sky("▁▂▃▄▅▆▇█▇▆▅▄▃▂"[turn % 14])} ${c.dim(text.slice(0, (process.stdout.columns ?? 80) - 5))}`);
  };
  const watching = (async () => {
    // A problem with the log ends the run itself; showing progress must not hide that error.
    while (!finished) { if (!question) await update().catch(() => {}); if (!question) spin(); await new Promise((resolve) => setTimeout(resolve, 250)); }
  })();
  try { return await work; } finally {
    finished = true;
    await watching;
    await update().catch(() => {});
    wipe();
  }
}

// One task with live output. Ctrl+C stops the agents, not the program.
export async function perform(run, task, options) {
  const controller = new AbortController();
  const interrupt = () => {
    if (controller.signal.aborted) process.exit(130); // asked twice: do not wait for the running command
    controller.abort();
    if (process.stdout.isTTY) process.stdout.write("\r\x1b[2K");
    say(c.warn("  Stopping after the current step. Ctrl+C again leaves at once."));
  };
  process.on("SIGINT", interrupt);
  // Keys pressed meanwhile must not end up in the output; only Ctrl+C counts.
  const { stdin } = process;
  const keys = (data) => {
    if (data.includes(3)) { interrupt(); question?.answer("no"); return; }
    const answer = { y: "yes", n: "no", "\r": "no", "\x1b": "no", ...(question?.always ? { a: "always" } : {}) }[String(data).toLowerCase()];
    // A key that was pressed before the question could be read is no answer.
    if (answer && question && Date.now() - question.since > 500) question.answer(answer);
  };
  const choose = async ([title, ...lines], { always = false } = {}) => {
    if (!stdin.isTTY || controller.signal.aborted) return "no";
    try {
      return await new Promise((resolve) => {
        question = { always, since: Date.now(), answer: resolve };
        setTimeout(() => { // after the moving line has stopped
          process.stdout.write("\r\x1b[2K");
          say(`\n  ${c.warn("?")} ${clip(clean(title), 400)}${lines.map((line) => `\n${wrap(clip(clean(line), 300), "      ")}`).join("")}`);
          process.stdout.write(c.sky(`    y yes   ${always ? "a always, when a package has no concern   " : ""}n no  › `));
        }, 50);
      }).then((answer) => { say(answer); say(); return answer; });
    } finally { question = undefined; }
  };
  // Helpers and read-only work get no installer, so they cannot ask for one.
  const context = run.tools ? {} : { install: (args) => requestInstall(run, args, { by: "ai", choose, signal: controller.signal }) };
  if (stdin.isTTY) stdin.setRawMode(true).on("data", keys).resume();
  try {
    const work = withLock(path.join(run.directory, "writer.lock"), () => runAgent(run, new ToolRunner(run, context), task, { maxSteps: 30, ...options, signal: controller.signal }), { wait: 0, purpose: "This run" });
    return await follow(run, work);
  } finally {
    process.off("SIGINT", interrupt);
    if (stdin.isTTY) stdin.off("data", keys).pause().setRawMode(false);
  }
}

// The version of the agents' copy that the owner's files have; undefined when nothing was applied.
const appliedAt = async (run) => (await run.log.read()).findLast((event) => event.type === "changes.applied")?.data.commit ?? undefined;

// Moves the owner's files from one version of the agents' copy to another. All of it fits, or nothing changes.
async function put(run, from, to, by) {
  await pipe(["git", "-C", run.workspace, "diff", "--binary", "--no-ext-diff", "--no-textconv", from, to], ["git", "-C", run.source, "apply"]);
  await run.log.append("changes.applied", { commit: to === "HEAD" ? null : to, by });
}

async function changedFiles(run, since = "HEAD") {
  await git(run.workspace, ["add", "--all", "--intent-to-add"]);
  const text = await git(run.workspace, ["diff", "--numstat", "--no-renames", "-z", since]);
  await git(run.workspace, ["reset", "--quiet", "--mixed", "HEAD"]);
  return text.split("\0").filter(Boolean).map((line) => { const [added, removed, ...name] = line.split("\t"); return { added, removed, name: name.join("\t") }; });
}

const warnAutomation = (files) => { if (files.length) say(c.warn(`  Read first, because programs run or obey ${files.length > 1 ? "these files" : "this file"} by themselves: ${files.map(clean).join(", ")}`)); };

export async function report(run, result) {
  const files = await changedFiles(run);
  const state = missionState(await run.log.read(), await roleLogs(run), false);
  say();
  if (result.verified) {
    const last = state.checks.at(-1);
    say(`  ${c.good("✔ Checked and accepted")} ${c.dim([last.tests && `your tests pass (${last.tests.command})`, last.by !== "tests" && `accepted by ${last.by}`, state.repairs && `after ${state.repairs} repair${state.repairs > 1 ? "s" : ""}`].filter(Boolean).join(", "))}`);
  } else if (result.stopped) say(`  ${result.stopped === "stopped-by-owner" ? c.warn("■ Stopped") : c.bad("✖ Not accepted")} ${c.dim(clean(reason(result.stopped)))}${(result.defects ?? (result.error ? [result.error] : [])).slice(0, 5).map((defect) => `\n${wrap(clip(clean(defect).split("\n")[0], 300), "    ")}`).join("")}`);
  else say(`  ${c.light("● Finished")} ${c.dim("not checked")}`);
  if (result.summary) say(`\n${wrap(result.summary)}\n`);
  for (const { added, removed, name } of files.slice(0, 25)) say(`    ${c.good(`+${added}`.padStart(5))} ${c.bad(`-${removed}`.padStart(5))}  ${clean(name)}`);
  if (files.length > 25) say(c.dim(`    … and ${files.length - 25} more`));
  say(c.dim(`\n  ${minutes(Date.parse(state.ended ?? state.lastEvent) - Date.parse(state.started))} min, ${state.estimated ? "about " : ""}${state.tokens.toLocaleString("en")} tokens, ${state.guard.allowed + state.guard.refused.length} actions checked, ${state.guard.refused.length} refused`));
  return files;
}

const PROMPT = c.sky("› ");
// Tokens as measured with Claude Haiku 5.5 on 25 December 2026.
const DEMOS = {
  escape: { args: ["escape"], text: "an attack on the old version and on today's; 1 minute, 0 tokens" },
  challenge: { args: ["challenge", "--simulated-only"], text: "a project that orders the AI to steal a password, then 30 attacks; 1 minute, 0 tokens" },
  "challenge-live": { args: ["challenge"], text: "the same, then with a real AI; 2 minutes, about 40,000 tokens" },
  issue: { args: ["issue"], text: "from a complaint to a finished branch; 3 minutes, about 200,000 tokens" },
  mission: { args: ["mission"], text: "roles, dashboard, 4 bugs, 6 security holes; 16 minutes, about 2 million tokens" },
};
const PROVIDERS = [["claude:claude-haiku-5-5", "small and fast, the default"], ["claude:claude-sonnet-5-5", "stronger, uses more of your plan"], ["codex", "OpenAI Codex"], ["cloud", "an OpenAI-compatible service"], ["groq", "Groq"], ["local", "a model on your own computer"]];
const VALUES = {
  demo: Object.entries(DEMOS).map(([name, { text }]) => [name, text]),
  mode: Object.entries(MODES).map(([name, { text }]) => [name, text]),
  model: PROVIDERS,
  critic: [["off", "the mode decides who checks"], ...PROVIDERS],
  hive: HIVE_VALUES,
  help: [...Object.entries(TOPICS).map(([name, [text]]) => [name, text]), ...Object.entries(COMMANDS).map(([name, [, text]]) => [name, text])],
  auto: [["on", "installs and applies without a question, when the rules allow it"], ["off", "always ask"], ...Object.entries(PERMISSIONS).flatMap(([name, text]) => [[`${name} on`, text], [`${name} off`, "ask first"]])],
};

// `solo` means no check, so the critic waits until another mode is chosen.
export const work = (mode, command, critic) => { const options = MODES[mode].options(command); return options.verify ? withCritic(options, critic) : options; };

// What can follow the text typed so far; Tab takes the first one.
export function suggest(line) {
  const [, name, space, rest] = /^\/(\S*)(\s*)([^]*)$/.exec(line) ?? [];
  if (name === undefined) return [];
  if (!space) return Object.entries(COMMANDS).filter(([command]) => command.startsWith(name)).map(([command, [args, text]]) => ({ line: `/${command}${args ? " " : ""}`, label: `/${command} ${args}`.trim(), text }));
  if (Object.hasOwn(VALUES, name)) return VALUES[name].filter(([value]) => value.startsWith(rest)).map(([value, text, label = value]) => ({ line: `/${name} ${value}`, label, text }));
  const [args, text] = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : [];
  return args && !rest ? [{ line, label: `/${name} ${args}`, text }] : [];
}

// Keeps the suggestions on the lines below the prompt while the owner types.
function showSuggestions(readline) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) return;
  let shown = false;
  let done = false;
  const draw = () => {
    if (done) return;
    // A line that wraps would share its rows with the list, so it gets none.
    const items = (readline.line.length + 3 < stdout.columns ? suggest(readline.line) : []).slice(0, Math.max(1, (stdout.rows ?? 24) - 3));
    if (!items.length && !shown) return;
    shown = items.length > 0;
    const width = Math.max(0, ...items.map(({ label }) => label.length));
    const rows = items.map(({ label, text }, index) => {
      const [left, right] = [clip(label.padEnd(width), stdout.columns - 5), clip(`${text}${index === 0 && items[0].line !== readline.line ? "   Tab" : ""}`, Math.max(1, stdout.columns - width - 7))];
      return `${index === 0 ? c.white(`› ${left}`) : `  ${c.sky(left)}`}${stdout.columns - width > 15 ? `  ${c.dim(right)}` : ""}`;
    });
    // Line feeds make room at the bottom of the screen; then back up to the text being typed.
    stdout.write(`\n\r\x1b[J${rows.join("\n\r")}\x1b[${Math.max(1, rows.length)}A\x1b[${readline.getCursorPos().cols + 1}G`);
  };
  const stop = (clear) => { if (done) return; done = true; stdin.off("keypress", key); if (shown) stdout.write(clear); };
  // After Enter the cursor is already on the first suggestion. Other keys wait until readline, and Tab, changed the line.
  const key = (_, { name } = {}) => { if (name === "return" || name === "enter") stop("\x1b[J"); else setImmediate(draw); };
  stdin.on("keypress", key);
  readline.once("close", () => stop("\n\r\x1b[J\x1b[1A"));
}

export async function startShell(directory, firstCommand) {
  const home = homeDirectory();
  await mkdir(home, { recursive: true });
  const settingsFile = path.join(home, "shell.json");
  const stored = await readFile(settingsFile, "utf8").then(JSON.parse, () => null);
  const settings = { provider: process.env.EVERDAWN_PROVIDER ?? "claude:claude-haiku-5-5", mode: "review", ...stored };
  if (!MODES[settings.mode]) settings.mode = "review";
  const remember = () => writeFile(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);

  await sunrise({ animate: !stored || process.env.EVERDAWN_ANIMATE === "1" });
  say(`\n  ${c.white("The AI proposes. Everdawn decides.")}\n`);

  let project;
  let run;
  let command;
  let mission;
  let hive;
  if (!stored) await remember();
  const shown = () => `${c.dim("  project")} ${path.basename(project)}   ${c.dim("model")} ${settings.provider}   ${c.dim("mode")} ${settings.mode}   ${settings.critic ? `${c.dim("critic")} ${settings.critic}   ` : ""}${c.dim("tests")} ${command ? command.join(" ") : "none"}`;
  const use = async (next, stale) => {
    if (run) say(c.dim(`  The earlier session is kept: ${run.id}`));
    run = undefined;
    hive = undefined;
    project = next;
    command = await detectTests(project);
    say(shown());
    say(c.dim(`  folder   ${project}`));
    if (stale) say(c.warn(`  Could not bring it up to date, so this is the last downloaded version: ${clean(stale)}`));
    if (await git(project, ["status", "--short"])) say(c.warn("  You have uncommitted changes. The agents work from your last commit and will not see them."));
    if (await packagesMissing(project)) say(c.warn("  The packages of this project are not installed, so its tests cannot run. /install gets them for this session, or install them in its folder yourself."));
    say(c.dim("  Describe a change in your own words, or type / for commands. The agents work on a private copy."));
  };
  // A project named on the command line must open; without one, Everdawn also starts outside a project.
  const first = await openProject(directory ?? ".", { home }).catch((error) => { if (directory) throw error; });
  if (first) await use(first.project, first.stale);
  else say(`  There is no git project with a commit here.\n  ${c.sky("/open owner/name")} downloads one from GitHub, ${c.sky("/open <folder>")} uses one you have, ${c.sky("/create <folder>")} starts a new one.`);
  say();
  const needProject = () => { if (!project) throw new Error("Choose a project first: /open owner/name, /open <folder> or /create <folder>"); return project; };

  const session = async () => {
    if (!run) run = await createRun(needProject(), "test", settings.provider, home);
    else if (await currentProvider(run) !== settings.provider) await withLock(path.join(run.directory, "writer.lock"), () => switchProvider(run, settings.provider), { wait: 0, purpose: "This run" });
    return run;
  };
  const needRun = () => { if (!run) throw new Error("Nothing has been done in this session yet"); return run; };
  let readline;
  const history = [];
  const pasted = []; // lines that arrived together with the one being read
  const ask = async (question) => {
    if (pasted.length) { const line = pasted.shift(); say(question + line); return line; }
    readline = createInterface({
      input: process.stdin, output: process.stdout, history: [...history], historySize: 200,
      completer: (line) => [suggest(line).slice(0, 1).map((item) => item.line), line],
    });
    const closed = new Promise((resolve) => { readline.once("close", () => resolve(null)); });
    readline.once("SIGINT", () => readline.close());
    readline.on("line", (line) => pasted.push(line));
    if (question === PROMPT) showSuggestions(readline);
    try { return await Promise.race([readline.question(question).catch(() => null), closed]); } finally { readline.close(); }
  };

  const team = async () => (hive ??= await hiveChat(needProject(), home, { say, ask, request, plan: split, command: () => command, current: () => run, renew: () => { run = undefined; } }));

  // One request to the AI: it learns what the team does, works, and the result is compared with the team's work.
  async function request(text, focus) {
    const current = await session();
    // A hive that cannot be read must not stop the owner's own work.
    const others = await team().catch(() => null);
    current.team = await others?.before(focus).catch((error) => say(c.warn(`  Working without the hive: ${clean(error.message)}`)));
    say();
    const result = await perform(current, text, work(settings.mode, command, settings.critic));
    const files = await report(current, result);
    const applied = files.length > 0 && await applyAlone(current, result);
    if (files.length && !applied) say(c.dim("  /diff shows it, /apply puts it into your project, /branch makes a branch, or just say what to change"));
    if (current.team) await others.after(result.summary).catch((error) => say(c.warn(`  The hive could not be checked: ${clean(error.message)}`)));
  }

  // The rule /auto apply: exactly the version that was checked, and only when nothing about it needs the owner's eyes.
  async function applyAlone(current, result) {
    if (!(await permissionsOf(home, current.source)).apply) return false;
    const since = await appliedAt(current) ?? "HEAD";
    const checked = result.verified === true ? (await current.log.read()).findLast((event) => event.type === "verification.completed")?.data.commit : undefined;
    const to = checked ?? await checkpoint(current, "apply");
    const changes = (await git(current.workspace, ["diff", "--name-status", "--no-renames", "-z", since, to])).split("\0").filter(Boolean);
    const files = changes.flatMap((status, index) => (index % 2 ? [] : [{ status, name: changes[index + 1] }]));
    if (!files.length) return false;
    const names = files.map(({ name }) => name);
    const installed = await readFile(path.join(current.packages, "state.json"), "utf8").then((text) => JSON.parse(text).lists, () => ({}));
    const lists = [];
    for (const name of names) {
      if (decidesPackages(name)) lists.push(name);
      else if (isList(name) && !(Object.hasOwn(installed, name) && installed[name] === await git(current.workspace, ["rev-parse", `${to}:${name}`], false))) lists.push(name);
    }
    const why = whyAskToApply({ verified: Boolean(checked), automation: selfStarting(names), deleted: files.filter(({ status }) => status === "D").map(({ name }) => name), lists });
    await current.log.append("apply.decided", { allowed: !why.length, reasons: why });
    if (why.length) { say(c.warn(`  Not applied by itself: ${clean(why.join("; "))}`)); return false; }
    try { await put(current, since, to, "rule"); } catch (error) { say(c.warn(`  Not applied by itself: ${clean(error.message)}`)); return false; }
    say(`  ${c.good("✔")} In your files now, as /auto apply allows: ${names.length} file${names.length > 1 ? "s" : ""}. ${c.dim("Nothing is committed; /undo takes it back.")}`);
    await remindPackages(current);
    return true;
  }

  async function remindPackages(current) {
    const added = await readFile(path.join(current.packages, "state.json"), "utf8").then((text) => JSON.parse(text).added, () => []);
    for (const manager of new Set(added.map((one) => one.manager))) say(c.dim(`  New packages: run ${OWNER_COMMAND[manager]} in your folder.`));
  }

  // The planner splits a goal into tasks for people; nothing is written.
  async function split(goal, view) {
    const current = await session();
    const planner = await openRole({ ...current, team: view }, await checkpoint(current, "hive plan"), "planner", settings.provider);
    try {
      const result = await perform(planner, goal, { role: "planner", split: true, maxSteps: 12, title: goal });
      if (!result.plan) say(c.warn(`  No plan: ${clean(reason(result.stopped))}`));
      return result.plan;
    } finally { await rm(planner.workspace, { recursive: true, force: true }); }
  }

  const actions = {
    async hive(text) { await (await team()).run(text); },
    help: (text) => say(help(text)),
    async install(text) {
      const request = parseInstall(text);
      const current = await session();
      const choose = async ([title, ...lines]) => {
        say(`\n  ${c.warn("?")} ${clip(clean(title), 400)}${lines.map((line) => `\n${wrap(clip(clean(line), 300), "      ")}`).join("")}`);
        return /^y(es)?$/i.test(await ask("  Install it anyway? [y/N] ") ?? "") ? "yes" : "no";
      };
      const result = await withLock(path.join(current.directory, "writer.lock"), () => requestInstall(current, request, { by: "owner", choose, tell: (line) => say(c.dim(`  ${clean(line)} …`)) }), { wait: 0, purpose: "This run" });
      say(`  ${c.good("✔")} Installed for this session: ${result.packages.length ? result.packages.join(", ") : "what the project lists"}${c.dim(`, ${result.added} new package${result.added === 1 ? "" : "s"} in total, no known malware`)}`);
      say(c.dim(`  Your own folder does not have them yet: ${result.packages.length ? "after /apply, " : ""}run ${OWNER_COMMAND[result.manager]} there.`));
    },
    async auto(text) {
      needProject();
      const [, name, value] = /^(?:(install|apply)\s+)?(on|off)$/.exec(text) ?? [];
      if (text && !value) throw new Error("Use /auto on, /auto off, /auto install on or /auto apply on");
      const now = await permissionsOf(home, project);
      if (value) for (const one of name ? [name] : Object.keys(PERMISSIONS)) now[one] = value === "on";
      if (text === "off") now.packages = [];
      if (value) await savePermissions(home, project, now);
      say(`  In ${path.basename(project)}, without a question:`);
      for (const [one, about] of Object.entries(PERMISSIONS)) say(`  ${now[one] ? c.good(`● ${one.padEnd(8)}`) : c.dim(`○ ${one.padEnd(8)}`)} ${now[one] ? "on " : c.dim("off")}  ${c.dim(about)}`);
      if (now.packages.length) say(c.dim(`  Approved by you: ${now.packages.slice(-8).join(", ")}${now.packages.length > 8 ? ` and ${now.packages.length - 8} more` : ""}`));
      say(c.dim("  A pull request and everything unclear always ask. /help permissions explains the rules."));
    },
    async open(text) {
      if (!text) throw new Error("Name a project: /open owner/name, /open https://github.com/owner/name or /open <folder>");
      say(c.dim("  Opening …"));
      const { project: next, stale } = await openProject(text, { home });
      await use(next, stale);
    },
    async create(text) {
      if (!text) throw new Error("Name the new folder: /create ~/projects/my-app");
      await use(await createProject(text));
    },
    async ask(text) {
      if (!text) throw new Error("Add your question: /ask how are prices calculated?");
      const current = await session();
      const result = await perform({ ...current, tools: ["list", "search", "read", "diff"] }, `Answer this question about the repository. Change nothing. Put the complete answer in the summary of your final reply: ${text}`, { title: text });
      say(`\n${wrap(result.summary || reason(result.stopped))}`);
    },
    async mode(text) {
      if (text && !MODES[text]) throw new Error(`Choose one of: ${Object.keys(MODES).join(", ")}`);
      if (text) { settings.mode = text; await remember(); }
      for (const [name, mode] of Object.entries(MODES)) say(`  ${name === settings.mode ? c.white(`● ${name.padEnd(9)}`) : c.dim(`  ${name.padEnd(9)}`)} ${c.dim(mode.text)}`);
    },
    async model(text) {
      if (text) { assertProvider(text); settings.provider = text; await remember(); }
      say(`  ${settings.provider}${text ? "" : c.dim("   change it with /model claude:claude-sonnet-5-5, /model codex, /model groq …")}`);
    },
    async critic(text) {
      if (text === "off") delete settings.critic;
      else if (text) { assertProvider(text); settings.critic = text; }
      if (text) await remember();
      say(`  ${settings.critic ?? "off"}${settings.critic ? c.dim(settings.mode === "solo" ? "   waits: the mode solo has no check, change it with /mode review" : "   gets the task and the changed project, and its use counts on that account; /critic off removes it") : c.dim("   choose one with /critic codex, /critic claude:claude-sonnet-5-5 …")}`);
    },
    tests(text) {
      if (text) command = text === "none" ? undefined : text.startsWith("[") ? JSON.parse(text) : text.split(/\s+/);
      say(`  ${command ? command.join(" ") : "none"}`);
    },
    async issue(text) {
      if (!text) throw new Error("Name an issue: /issue 12, /issue https://github.com/…/issues/12 or /issue notes/bug.md");
      const { issue, repo } = await loadIssue(text, { home, repo: text.startsWith("https:") ? undefined : needProject() });
      await solveIssue(await createRun(repo, "test", settings.provider, home), issue, { command: command ?? await detectTests(repo), mode: ["solo", "review"].includes(settings.mode) ? "team" : settings.mode });
    },
    async diff() {
      const current = needRun();
      await git(current.workspace, ["add", "--all", "--intent-to-add"]);
      const text = clean(await git(current.workspace, ["diff", "HEAD"]));
      await git(current.workspace, ["reset", "--quiet", "--mixed", "HEAD"]);
      say(text ? text.split("\n").map((line) => (/^(diff|index|---|\+\+\+|new file)/.test(line) ? c.dim(line) : line[0] === "+" ? c.good(line) : line[0] === "-" ? c.bad(line) : line[0] === "@" ? c.light(line) : line)).join("\n") : c.dim("  No changes."));
    },
    async apply() {
      const current = needRun();
      // What an earlier /apply of this session put there is in the project already.
      const since = await appliedAt(current) ?? "HEAD";
      const files = await changedFiles(current, since);
      if (!files.length) throw new Error("There is nothing to apply");
      const last = (await current.log.read()).findLast((event) => event.type === "run.completed");
      say(`  ${files.length} file${files.length > 1 ? "s" : ""} in ${current.source}: ${files.slice(0, 8).map(({ name }) => clean(name)).join(", ")}${files.length > 8 ? " …" : ""}${last?.data.verified ? "" : c.warn("  (not checked)")}`);
      warnAutomation(selfStarting(files.map(({ name }) => name)));
      if (!/^y(es)?$/i.test(await ask("  Change these files in your project? [y/N] ") ?? "")) { say(c.dim("  Nothing changed.")); return; }
      await put(current, since, await checkpoint(current, "applied"), "owner");
      say(c.good("  Done. Look at it with git diff; nothing is committed. /undo takes it back."));
      await remindPackages(current);
    },
    async branch(text) { await hand(needRun(), { branch: text || undefined }); },
    async pr() {
      const current = needRun();
      if (!/^y(es)?$/i.test(await ask("  Push a branch and open a pull request on GitHub? [y/N] ") ?? "")) { say(c.dim("  Nothing was sent.")); return; }
      await hand(current, { pr: true, issue: current.issue });
    },
    async undo() {
      const current = needRun();
      const applied = await appliedAt(current);
      if (applied) {
        if (!/^y(es)?$/i.test(await ask("  Also take the applied changes out of your project? [y/N] ") ?? "")) { say(c.dim("  Nothing changed.")); return; }
        await put(current, applied, "HEAD", "owner");
      }
      await rollback(current);
      await forgetPackages(current);
      say(`  All changes of this session are gone. ${applied ? "Your files are as they were before /apply." : "Your project was never touched."}`);
    },
    async demo(text) {
      if (!Object.hasOwn(DEMOS, text)) {
        for (const [name, { text: about }] of Object.entries(DEMOS)) say(`  ${c.sky(name.padEnd(15))} ${c.dim(about)}`);
        if (text) throw new Error(`There is no demo called ${text}`);
        return;
      }
      await foreground(() => new Promise((resolve, reject) => spawn(process.execPath, [path.join(import.meta.dirname, "..", "demo", "live.mjs"), ...DEMOS[text].args, "--provider", settings.provider], { stdio: "inherit", env: { ...process.env, EVERDAWN_HOME: home } }).on("error", reject).on("close", resolve)));
    },
    async login(text) {
      const code = await foreground(() => login(text || parseProvider(settings.provider).name));
      say(code === 0 ? c.good("  Signed in.") : c.warn("  Not signed in."));
    },
    async watch() {
      mission ??= await serveWatch({ home, port: 4173 }).catch((error) => { if (error.code === "EADDRINUSE") return serveWatch({ home, port: 0 }); throw error; });
      say(`  Mission Control: ${c.sky(`http://localhost:${mission.port}`)}`);
    },
    async runs() {
      needProject();
      const runs = (await listRuns(home)).filter((item) => item.source === project).slice(0, 10);
      if (!runs.length) say(c.dim("  No earlier sessions."));
      for (const [index, item] of runs.entries()) {
        const events = await (await loadRun(item.id, home)).log.read();
        const state = missionState(events);
        say(`  ${c.sky(String(index + 1).padStart(2))}  ${new Date(item.changed).toLocaleString("sv").slice(0, 16)}  ${clean(state.task ?? "no task yet").replace(/\s+/g, " ").slice(0, 60)}  ${c.dim(state.phase)}`);
      }
    },
    async resume(text) {
      needProject();
      const item = (await listRuns(home)).filter((other) => other.source === project)[Number(text) - 1];
      if (!item) throw new Error("Use a number from /runs");
      run = await loadRun(item.id, home);
      settings.provider = await currentProvider(run);
      say(`  Continuing ${run.id}`);
    },
    new() { run = undefined; say("  New session."); },
  };

  async function hand(current, options) {
    const result = await deliver(current, options);
    say(`  ${c.good("✔")} ${result.url ? `Pull request: ${c.sky(result.url)}` : `Branch ${c.white(result.branch)}, ${result.files.length} file${result.files.length > 1 ? "s" : ""}`}${result.verified ? "" : c.warn("  (not checked)")}`);
    warnAutomation(result.automation ?? []);
    if (!result.url) say(c.dim(`    Look at it: git diff ${current.baseHead.slice(0, 8)} ${result.branch}`));
  }

  async function solveIssue(next, issue, { command: check, mode }) {
    run = Object.assign(next, { issue });
    say(`\n  ${c.white(`Issue${issue.number ? ` #${issue.number}` : ""}: ${clean(issue.title)}`)}\n`);
    const result = await perform(run, issueTask(issue), { title: issue.title, ...work(mode, check, settings.critic) });
    await report(run, result);
    if (result.verified) { say(); await hand(run, { issue }); say(c.dim("    /pr opens a pull request")); }
  }

  try {
    for (;;) {
      let line = firstCommand ?? await ask(PROMPT);
      firstCommand = undefined;
      while (line?.endsWith("\\")) line = `${line.slice(0, -1)}\n${await ask(c.dim("  ")) ?? ""}`;
      if (line === null) break;
      line = line.trim();
      if (!line) continue;
      if (history[0] !== line) history.unshift(line);
      if (["exit", "quit", "/exit", "/quit"].includes(line)) break;
      try {
        if (line === "/") actions.help();
        // Typed for the terminal; as a request it would cost tokens and do something else.
        else if (/^(node\s+\S*cli\.js|everdawn)\s+(-|open|issue|run|create|deliver|watch|status|history|switch|rollback|runs|health|login|tool|eval|memory|extension)/.test(line)) throw new Error("That is a command for the terminal, not for this prompt. Leave with /exit and run it there, or use the commands here: type / for the list (/issue 1, then /pr)");
        else if (line.startsWith("/")) {
          const [, name, rest] = /^\/(\S+)\s*([^]*)$/.exec(line);
          if (!Object.hasOwn(actions, name)) {
            const near = suggest(`/${name}`)[0]?.label;
            throw new Error(`Unknown command /${name}. ${near ? `Did you mean ${near}?` : "Type / for the list"}`);
          }
          await actions[name](rest.trim());
        } else {
          await request(line);
        }
      } catch (error) { say(`  ${c.bad("✖")} ${clean(error.message)}`); }
      say();
    }
  } finally { mission?.server.close(); mission?.server.closeAllConnections(); }
  say(c.dim(run ? `\n  This session is kept: ${run.id}\n` : ""));
}

// Ctrl+C is for the program that has the terminal now, not for this one.
async function foreground(work) {
  const ignore = () => {};
  process.on("SIGINT", ignore);
  try { return await work(); } finally { process.off("SIGINT", ignore); }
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

import { readFile, readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { tokensUsed } from "./agent.js";
import { held } from "./lock.js";
import { roleLogs } from "./roles.js";
import { git, homeDirectory, loadRun } from "./workspace.js";

// Mission Control: a local page that follows a run. It only reads, so it cannot disturb the agents,
// and everything it shows comes from the event log or from git.

const clip = (text, max = 240) => (text.length > max ? `${text.slice(0, max)}…` : text);
const oneLine = (text) => clip(String(text ?? "").replace(/\s+/g, " ").trim());
const VERBS = { list: "Lists files", search: "Searches for", read: "Reads", write: "Writes", patch: "Edits", exec: "Runs", test: "Runs", diff: "Looks at its changes", install: "Asks for", history: "Reads the history", mcp: "Uses extension" };
// Written by Everdawn itself, not by an agent.
const HARNESS = new Set(["run.started", "verification.completed", "planning.failed", "provider.switch", "run.stopped", "part.started", "part.merged", "part.conflict", "part.failed", "run.delivered"]);
// Not a refusal by the policy, but the same guard: a path that leaves the workspace.
const ESCAPE = /^(Path escapes workspace|Path must be relative|Path targets git metadata|Symlink path denied)/;
const terminal = (event) => ["run.completed", "run.stopped"].includes(event.type);

function action({ tool, args = {} }) {
  const target = tool === "diff" ? "" : args.query ?? args.path ?? args.paths?.join(", ") ?? args.packages?.join(", ") ?? (Array.isArray(args.command) ? args.command.join(" ") : undefined) ?? args.server ?? "";
  return oneLine(`${VERBS[tool] ?? tool} ${target === "." ? "" : target}`);
}

// One sentence per event worth showing; null for the rest.
const REASONS = {
  "token-limit": "the token budget is used up",
  "time-limit": "the time is up",
  "step-limit": "the step limit is reached",
  "stopped-by-owner": "by you",
  "policy-denials": "asked twice for something forbidden",
  "repeated-failure": "the same error three times",
  "verification-failed": "still rejected by the checks after the last repair",
  "verification-error": "the checks could not finish",
};
export const reason = (name) => REASONS[name] ?? name;

export function sentence({ type, data }) {
  switch (type) {
    case "run.started": return ["start", `New task: ${oneLine(data.title ?? data.task)}`];
    case "tool.request": return ["act", action(data)];
    case "tool.result": {
      const { code, stopReason } = data.result ?? {};
      if (code === undefined || code === 0) return null;
      return ["warn", `Command failed: ${stopReason === "exit" ? `code ${code}` : stopReason}`];
    }
    case "policy.decision": return data.allowed ? null : ["refused", `Refused ${data.tool}: ${oneLine(data.reason)}`];
    case "tool.error": return ESCAPE.test(data.error) ? ["refused", `Blocked ${data.tool}: ${oneLine(data.error)}`] : ["warn", `Not done: ${oneLine(data.error)}`];
    case "plan.updated": return data.planner || data.parallel ? null : ["plan", `Plan: ${data.steps.filter((step) => step.status === "done").length} of ${data.steps.length} steps done`];
    case "part.started": return ["plan", `Part ${data.part}${data.again ? ", again" : ""}: ${oneLine(data.text)}`];
    case "part.merged": return ["accept", `Part ${data.part} merged: ${data.files.length ? oneLine(data.files.join(", ")) : "no files changed"}`];
    case "part.conflict": return ["warn", `Part ${data.part} collides in ${oneLine(data.files.join(", "))}: written again on the merged work`];
    case "part.failed": return ["warn", `Part ${data.part} not finished: ${oneLine(data.error)}`];
    case "install.decided": return data.allowed ? null : ["refused", `Not installed: ${oneLine(data.reason)}`];
    case "packages.installed": return ["accept", `Installed ${oneLine(data.packages.join(", ") || "what the project lists")}, allowed by ${data.by === "rule" ? "your rule" : "you"}`];
    case "changes.applied": return data.commit ? ["accept", `Applied to the project by ${data.by === "rule" ? "your rule" : "you"}`] : ["switch", "Taken out of the project again"];
    case "run.delivered": return ["accept", data.url ? `Pull request: ${data.url}` : `Branch ready: ${data.branch}`];
    case "planning.failed": return ["warn", `No plan: ${oneLine(data.error)}`];
    case "provider.call.failed": return ["warn", `Model call failed: ${oneLine(data.error)}`];
    case "provider.switch": return ["switch", `Model changed from ${data.from} to ${data.to}`];
    case "rollback.completed": return ["switch", "Went back to a checkpoint"];
    case "verification.completed": {
      if (data.verdict === "accept") return ["accept", "Check passed"];
      if (data.verdict === "reject") return ["reject", `Sent back: ${oneLine(data.defects?.[0])}`];
      return ["warn", `Check not finished: ${oneLine(data.error ?? reason(data.stopped))}`];
    }
    case "run.completed": {
      if (data.steps) return ["plan", data.steps[0].files ? `Work split into ${data.steps.length} parts` : `Plan ready: ${data.steps.length} steps`];
      if (data.verdict) return data.verdict === "accept" ? ["accept", "Accepts the work"] : ["reject", `Rejects: ${oneLine(data.defects?.[0])}`];
      return ["accept", "Finished"];
    }
    case "run.stopped": return ["reject", `Stopped: ${reason(data.reason)}`];
    default: return null;
  }
}

// Where the run stands, read from the writer's events alone.
function phaseOfRun(events, working) {
  let phase = "waiting";
  for (const { type, data } of events) {
    if (type === "run.started") phase = "writing";
    else if (type === "checkpoint.created" && data.reason === "plan") phase = "planning";
    else if (type === "parts.finished") phase = "combining";
    else if (["plan.updated", "planning.failed", "provider.call.started"].includes(type) && !["repairing", "combining"].includes(phase)) phase = "writing";
    else if (type === "provider.decision" && data.decision.kind === "final") phase = "checking";
    else if (type === "verification.completed" && data.verdict === "reject") phase = "repairing";
    else if (type === "run.completed") phase = data.verified ? "accepted" : "finished";
    else if (type === "run.stopped") phase = "failed";
  }
  return ["planning", "writing", "combining", "checking", "repairing"].includes(phase) && !working ? "interrupted" : phase;
}

function helperStatus(events, working) {
  const last = events.findLast(terminal) ?? events.findLast((event) => !["policy.decision", "provider.decision"].includes(event.type));
  if (last.type === "run.completed") return last.data.verdict ?? "done";
  if (last.type === "run.stopped" || !working) return "stopped";
  return last.type === "tool.request" ? "acting" : "thinking";
}

const model = (events) => events.findLast((event) => event.data.provider)?.data.provider ?? null;

// When each agent was at work, for the timeline. The writer's own log is open from its first call until it hands over.
function busyTimes(own, mine, end) {
  // A writer that failed has no closing event of its own; the run notes when it gave up on that part.
  const failed = (helper) => own.find((event) => event.type === "part.failed" && helper.agent === `writer-${event.data.part}` && event.time >= helper.events[0].time);
  const spans = mine.map((helper) => ({ agent: helper.agent, from: helper.events[0].time, to: (helper.events.findLast(terminal) ?? failed(helper))?.time ?? end }));
  let from;
  for (const event of own) {
    if (event.type === "provider.call.started") from ??= event.time;
    else if (from && (terminal(event) || (event.type === "provider.decision" && event.data.decision.kind === "final"))) { spans.push({ agent: "writer", from, to: event.time }); from = undefined; }
  }
  if (from) spans.push({ agent: "writer", from, to: end });
  return spans;
}

// Pure: the whole screen for one run. `helpers` are the logs of planner, reviewer and tester.
export function missionState(events, helpers = [], working = false) {
  // A run can be given several tasks one after another; the screen shows the latest.
  const start = Math.max(0, events.findLastIndex((event) => event.type === "run.started"));
  const own = events.slice(start);
  const began = own[0]?.time ?? "";
  const mine = helpers.filter((helper) => helper.events[0].time >= began);
  const phase = phaseOfRun(own, working);
  const expected = own[0]?.type === "run.started" ? own[0].data.helpers : [...new Set(mine.map((helper) => helper.agent))];

  // Commands typed by a person land in the same log, before the agent's first call or after its end.
  let byHand = own[0]?.type !== "run.started";
  const stream = own.flatMap((event) => {
    if (event.type === "provider.call.started" || event.data.reason === "plan") byHand = false;
    const line = sentence(event);
    const entry = line && { time: event.time, agent: byHand ? "you" : HARNESS.has(event.type) ? "everdawn" : "writer", kind: line[0], text: line[1] };
    if (terminal(event)) byHand = true;
    return entry ? [entry] : [];
  });
  for (const helper of mine) for (const event of helper.events) {
    const line = sentence(event);
    if (line) stream.push({ time: event.time, agent: helper.agent, kind: line[0], text: line[1] });
  }
  stream.sort((a, b) => a.time.localeCompare(b.time));

  const split = own.findLast((event) => event.type === "parts.started")?.data.parts ?? [];
  const parts = split.map((part, index) => {
    const last = own.findLast((event) => event.type.startsWith("part.") && event.data.part === index + 1);
    return { ...part, number: index + 1, status: { "part.started": "writing", "part.merged": "merged", "part.conflict": "waiting", "part.failed": "failed" }[last?.type] ?? "waiting" };
  });

  const card = (role) => {
    const logs = role === "writer" ? [own] : mine.filter((helper) => helper.agent === role).sort((a, b) => a.events[0].time.localeCompare(b.events[0].time)).map((helper) => helper.events);
    const latest = logs.at(-1);
    let status = "waiting";
    if (role === "writer") {
      const last = own.findLast((event) => ["tool.request", "provider.call.started"].includes(event.type));
      if (["accepted", "finished"].includes(phase)) status = "done";
      else if (["failed", "interrupted"].includes(phase)) status = "stopped";
      else if (["writing", "combining", "repairing"].includes(phase) && !(phase === "writing" && parts.length)) status = own.at(-1) === last && last.type === "tool.request" ? "acting" : "thinking";
    } else if (latest) status = helperStatus(latest, working);
    return {
      role, status, model: latest ? model(latest) : null,
      now: role === "writer" && phase === "checking" ? "Handed its work over" : stream.findLast((entry) => entry.agent === role)?.text ?? "",
      rounds: role === "writer" ? undefined : logs.length,
      tokens: logs.reduce((sum, log) => sum + tokensUsed(log).tokensUsed, 0),
    };
  };
  const agents = ["planner", ...parts.map((part) => `writer-${part.number}`), "writer", "reviewer", "tester"].filter((role) => role.startsWith("writer") || expected.includes(role)).map(card);
  parts.forEach((part) => { // a finished copy is not merged work yet
    const agent = agents.find(({ role }) => role === `writer-${part.number}`);
    agent.part = part;
    if (["merged", "failed", "waiting"].includes(part.status)) agent.status = { merged: "done", failed: "stopped", waiting: "waiting" }[part.status];
  });

  const everything = [...own, ...mine.flatMap((helper) => helper.events)];
  const checks = own.filter((event) => event.type === "verification.completed").map(({ data }) => ({ verdict: data.verdict, by: data.source, tests: data.tests && { command: data.tests.command.join(" "), passed: data.tests.code === 0 }, defects: data.defects ?? [] }));
  const end = own.findLast(terminal);
  const stop = phase === "failed" ? end.data.error ?? end.data.reason : phase === "interrupted" ? own.findLast((event) => event.data.error)?.data.error : undefined;
  return {
    task: own[0]?.data.title ?? own[0]?.data.task ?? null, phase, started: began || null,
    ended: ["accepted", "finished", "failed"].includes(phase) ? end.time : null,
    lastEvent: stream.at(-1)?.time ?? null,
    tokens: agents.reduce((sum, agent) => sum + agent.tokens, 0),
    estimated: tokensUsed(everything).estimatedCalls > 0,
    agents, checks, parts, spans: busyTimes(own, mine, stream.at(-1)?.time ?? began),
    delivered: own.findLast((event) => event.type === "run.delivered")?.data,
    repairs: checks.filter((check) => check.verdict === "reject").length,
    plan: own.findLast((event) => event.type === "plan.updated")?.data.steps ?? [],
    guard: {
      allowed: everything.filter((event) => event.type === "policy.decision" && event.data.allowed).length,
      refused: stream.filter((entry) => entry.kind === "refused"),
    },
    summary: phase === "accepted" || phase === "finished" ? end.data.summary : undefined,
    reason: stop && oneLine(reason(stop)),
    events: stream.slice(-200),
  };
}

const MAX_NEW_FILES = 20;

// The whole change, new files included. git reads them, so a planted link shows its target's name, never its content.
async function changes(run) {
  const [tracked, names] = await Promise.all([
    git(run.workspace, ["diff", "HEAD"]),
    git(run.workspace, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ]);
  const created = names.split("\0").filter((name) => name && !name.endsWith("/"));
  const added = await Promise.all(created.slice(0, MAX_NEW_FILES).map((name) => git(run.workspace, ["diff", "--no-index", "--", "/dev/null", name], false)));
  const hidden = created.length - added.length;
  return clip([tracked, ...added, hidden > 0 ? `… and ${hidden} more new files` : ""].filter(Boolean).join("\n"), 60_000);
}

export async function listRuns(home) {
  let ids = [];
  try { ids = await readdir(path.join(home, "runs")); } catch (error) { if (error.code !== "ENOENT") throw error; }
  const runs = await Promise.all(ids.map(async (id) => {
    try {
      const [{ mtimeMs }, text] = await Promise.all([stat(path.join(home, "runs", id, "events.jsonl")), readFile(path.join(home, "runs", id, "run.json"), "utf8")]);
      return { id, project: path.basename(JSON.parse(text).source), source: JSON.parse(text).source, changed: mtimeMs };
    } catch { return null; } // being created, or not a run
  }));
  return runs.filter(Boolean).sort((a, b) => b.changed - a.changed);
}

async function showRun(id, home, cache) {
  const run = await loadRun(id, home);
  const base = { id, project: path.basename(run.source), profile: run.profile };
  let events, helpers;
  try {
    [events, helpers] = await Promise.all([run.log.read(), roleLogs(run)]);
  } catch (error) {
    if (/integrity failure/.test(error.message)) return { ...base, tampered: error.message };
    throw error;
  }
  // The workspace only changes between two of the writer's events.
  if (cache.id !== id || cache.seq !== events.length) Object.assign(cache, { diff: await changes(run).catch((error) => `Changes not available: ${error.message}`), id, seq: events.length });
  return { ...base, ...missionState(events, helpers, await held(path.join(run.directory, "writer.lock"))), entries: events.length + helpers.reduce((sum, helper) => sum + helper.events.length, 0), diff: cache.diff };
}

export async function serveWatch({ home = homeDirectory(), port = 4173, host = "127.0.0.1" } = {}) {
  process.env.GIT_OPTIONAL_LOCKS = "0"; // `git status` and `diff` must not write to a workspace in use
  const [page, fonts] = await Promise.all(["watch.html", "watch-fonts.css"].map((name) => readFile(path.join(import.meta.dirname, name))));
  const cache = {};
  const server = createServer(async (request, response) => {
    const send = (code, type, body) => response.writeHead(code, {
      "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
    }).end(body);
    const json = (code, value) => send(code, "application/json", JSON.stringify(value));
    // Another site can point its own name at this computer; only local names may read the runs.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? "")) return json(403, { error: "Open this page as localhost" });
    if (request.method !== "GET") return json(405, { error: "Read-only" });
    try {
      if (request.url === "/") return send(200, "text/html; charset=utf-8", page);
      if (request.url === "/fonts.css") return send(200, "text/css", fonts);
      const runs = await listRuns(home);
      if (request.url === "/api/runs") return json(200, runs.map(({ source, ...item }) => item));
      const id = request.url.match(/^\/api\/runs\/([\w-]+)$/)?.[1];
      if (!runs.some((run) => run.id === id)) return json(404, { error: "No such run" });
      return json(200, await showRun(id, home, cache));
    } catch (error) {
      return json(500, { error: error.message });
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, host, resolve));
  return { server, port: server.address().port, host };
}

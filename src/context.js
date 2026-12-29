import { cutMiddle, withoutPassedTests } from "./output.js";
import { parseProvider } from "./providers.js";
import { git, observableState } from "./workspace.js";

// A rough 4-chars-per-token estimate: providers tokenize differently, but the trend is what matters.
export const estimateTokens = (text) => Math.ceil(text.length / 4);

// Local models usually have small windows; hosted agents take far more. Groq's free tier allows 8k tokens
// a minute, prompt and answer together. Owner overrides per provider:
// EVERDAWN_<PROVIDER>_CONTEXT_TOKENS, e.g. EVERDAWN_LOCAL_CONTEXT_TOKENS=4096.
const DEFAULT_BUDGET = { codex: 32_000, claude: 32_000, cloud: 32_000, groq: 5_000, local: 8_000 };
const MIN_STATE_CHARS = 2_000;

export function contextBudget(provider, env = process.env) {
  const { name } = parseProvider(provider);
  const override = Number(env[`EVERDAWN_${name.toUpperCase()}_CONTEXT_TOKENS`]);
  return Number.isInteger(override) && override > 0 ? override : DEFAULT_BUDGET[name];
}

// The plan always travels in the context header, so its events are not repeated in the history.
const bookkeeping = new Set(["run.started", "provider.call.started", "provider.call.completed", "plan.updated", "planning.failed", "verification.completed", "part.started", "parts.started", "parts.finished"]);

// The latest verdict, until the run it judged is over.
export function lastVerification(events) {
  const event = events.findLast((item) => ["verification.completed", "run.completed", "run.stopped"].includes(item.type));
  return event?.type === "verification.completed" ? event.data : null;
}

export function currentPlan(events) {
  return events.findLast((event) => event.type === "plan.updated")?.data.steps ?? null;
}
const relevant = (event) => !bookkeeping.has(event.type) && !(event.type === "policy.decision" && event.data.allowed);

// Clips so the string's JSON encoding (quotes, escaped newlines) fits in `max` characters.
function clip(text, max) {
  let result = text;
  while (JSON.stringify(result).length > max && result.length > 0) {
    const keep = Math.floor(result.length * max / JSON.stringify(result).length) - 16;
    result = keep > 0 ? `${text.slice(0, keep)}…[truncated]` : "";
  }
  return result;
}

// One line per older event: names, ids, paths, codes and sizes survive; bodies (file text, output) do not.
function brief(value) {
  if (typeof value === "string") return value.length <= 60 ? value : `<${value.length} chars>`;
  if (Array.isArray(value)) return `[${value.length} items]`;
  if (value && typeof value === "object") return `{${Object.entries(value).map(([key, item]) => `${key}:${brief(item)}`).join(",")}}`;
  return JSON.stringify(value);
}

export function compactEvent({ seq, type, data }) {
  return clip(`#${seq} ${type} ${brief(data)}`, 240);
}

const isOutput = (event) => event.type === "tool.result" && typeof event.data.result?.stdout === "string";
const mapOutput = (event, change) => ({ ...event, data: { ...event.data, result: { ...event.data.result, stdout: change(event.data.result.stdout), stderr: change(event.data.result.stderr ?? "") } } });
const full = (event) => {
  const { seq, type, data } = isOutput(event) ? mapOutput(event, withoutPassedTests) : event;
  return { seq, type, data };
};
const size = (value) => JSON.stringify(value).length;

// Kept as an object when it fits (no double JSON escaping), otherwise a clipped string.
function fitted(event, max) {
  let value = full(event);
  if (size(value) > max && isOutput(value)) value = mapOutput(value, (text) => cutMiddle(text, Math.floor(max * 0.35)));
  return size(value) <= max ? value : clip(JSON.stringify(value), max);
}

// What happened since event `seq`, for a model that still has the earlier conversation: its own decisions
// are left out, results and failures stay whole. Null if it does not fit; then the full state is sent again.
export function buildNews(events, seq, maxChars) {
  const news = [];
  for (const event of events.filter((item) => item.seq > seq)) {
    if (event.type === "provider.decision") {
      if (event.data.note) news.push({ seq: event.seq, note: event.data.note });
    } else if (event.type !== "tool.request" && relevant(event)) news.push(fitted(event, Math.floor(maxChars * 0.4)));
  }
  const verification = lastVerification(events.filter((item) => item.seq > seq));
  if (verification?.verdict === "reject") news.push({ verificationRejected: { untrusted: true, source: verification.source, defects: clip(verification.defects.join("\n"), Math.floor(maxChars * 0.2)) } });
  const text = JSON.stringify(news);
  return text.length <= maxChars ? text : null;
}

// Builds the state shown to the model so that the whole prompt fits the provider's budget.
// Pure function of (log, workspace, budget): the same run state always gives the same context,
// so a switched-in provider sees exactly what the previous one would have.
export async function buildContext(run, availableChars) {
  const [state, events] = await Promise.all([observableState(run), run.log.read()]);
  let room = Math.max(MIN_STATE_CHARS, availableChars);
  const context = {
    run: state.run,
    profile: state.profile,
    provider: state.provider,
    baseHead: state.baseHead,
    head: state.head,
    status: clip(state.status, 4_000),
  };
  // Saves the step almost every run spent on listing files; a long list is cut, and the list tool shows the rest.
  context.files = clip(await git(run.workspace, ["ls-files", "--cached", "--others", "--exclude-standard"]), Math.min(4_000, Math.floor(room * 0.1)));
  const plan = currentPlan(events);
  if (plan) context.plan = plan;
  const verification = lastVerification(events);
  if (verification?.verdict === "reject") {
    context.verificationRejected = { untrusted: true, source: verification.source, defects: clip(verification.defects.join("\n"), Math.floor(room * 0.2)) };
  }
  room -= size(context);

  const history = events.filter(relevant);
  const lastOutcome = history.findLast((event) => ["tool.result", "tool.error", "policy.decision"].includes(event.type));
  if (lastOutcome) {
    context.lastToolOutcome = fitted(lastOutcome, Math.floor(room * 0.4));
    room -= size(context.lastToolOutcome) + 20;
  }

  const diffShare = Math.floor(room * 0.5);
  if (size(state.diff) > diffShare) {
    context.diffStat = clip(await git(run.workspace, ["diff", "--stat", "HEAD"]), Math.min(2_000, Math.floor(diffShare / 4)));
    context.diff = clip(state.diff, diffShare - size(context.diffStat));
    context.diffTruncated = true;
    room -= size(context.diffStat) + size(true) + 40;
  } else {
    context.diff = state.diff;
  }
  room -= size(context.diff) + 40;

  // Newest first: events in full while half the remaining room lasts, then one-line summaries.
  const fullShare = Math.floor(room / 2);
  const lines = [];
  let used = 0;
  let omitted = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const event = history[index];
    if (event === lastOutcome) continue;
    const item = used + size(full(event)) <= fullShare ? full(event) : compactEvent(event);
    if (used + size(item) + 1 > room) { omitted = history.slice(0, index + 1).filter((other) => other !== lastOutcome).length; break; }
    lines.push(item);
    used += size(item) + 1;
  }
  context.events = lines.reverse();
  if (omitted) context.omittedEvents = omitted;
  return context;
}

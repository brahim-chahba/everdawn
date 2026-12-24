import { callProvider } from "./providers.js";

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

const MAX_BUSY_MS = 60_000;

// How long a provider asks to wait, if that is short: too many calls at once, not an empty account.
export function busyWaitMs(error) {
  const [, minutes = 0, amount, unit] = /try again in (?:(\d+)m(?!s))?([\d.]+)(ms|s)\b/i.exec(messageOf(error)) ?? [];
  if (amount === undefined) return null;
  const wait = Number(minutes) * 60_000 + Number(amount) * (unit.toLowerCase() === "ms" ? 1 : 1000);
  return wait <= MAX_BUSY_MS ? wait : null;
}

export function classifyProviderFailure(error) {
  const message = messageOf(error).toLowerCase();
  const status = Number(error?.status ?? error?.statusCode);
  const code = String(error?.code ?? error?.cause?.code ?? "").toUpperCase();

  if (code === "EVERDAWN_CONFIGURATION" || status === 404) { // 404: no such model or endpoint
    return "configuration";
  }
  if (status === 401 || status === 403 || /not logged in|login required|authentication|unauthorized|invalid api key|oauth/.test(message)) {
    return "logged-out";
  }
  if (status === 429 && busyWaitMs(error) !== null) return "busy";
  if (status === 429 || /quota|usage limit|rate limit|credits|billing|exhausted/.test(message)) {
    return "quota";
  }
  if (["ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "EHOSTUNREACH", "ETIMEDOUT", "ENOTFOUND"].includes(code)
      || /network|fetch failed|connection error|timed? out|dns|socket/.test(message)) {
    return "network";
  }
  if (error instanceof SyntaxError || /json decision|json_validate_failed|failed to (?:generate|validate) json|model called a tool|output that could not be parsed|invalid provider decision|returned no result|empty response/.test(message)) {
    return "invalid-response";
  }
  return "provider";
}

export function normalizedProviderFailure(error) {
  return {
    category: classifyProviderFailure(error),
    message: messageOf(error),
  };
}

function validateHealthResponse(raw) {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("Provider returned an empty response");
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Provider did not return a JSON decision");
  const decision = JSON.parse(text.slice(start, end + 1));
  if (decision?.kind !== "final") throw new Error("Invalid provider decision kind for health check");
}

export async function checkProviderHealth(name, workspace = process.cwd(), options = {}) {
  const providerCall = options.providerCall ?? callProvider;
  const startedAt = Date.now();
  try {
    const raw = await providerCall(
      name,
      'Everdawn authenticated health check. Return exactly the JSON object {"kind":"final","summary":"healthy"} with no markdown.',
      workspace,
      options.loadSdk,
    );
    validateHealthResponse(raw);
    return { provider: name, ok: true, category: "healthy", elapsedMs: Date.now() - startedAt };
  } catch (error) {
    return { provider: name, ok: false, ...normalizedProviderFailure(error), elapsedMs: Date.now() - startedAt };
  }
}

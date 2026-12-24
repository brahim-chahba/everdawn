import { readFile } from "node:fs/promises";
import path from "node:path";
import { assertProvider } from "./providers.js";

// Owner-written rules in <EVERDAWN_HOME>/routing.json, outside every workspace and sandbox:
// { "phases": { "plan": "claude", "implement": "codex", "verify": "claude" },
//   "fallback": { "quota": ["cloud", "claude"], "network": ["local"] } }
// No scoring: a phase maps to one provider, a failure category to an ordered list.
const PHASES = new Set(["plan", "implement", "verify"]);
const CATEGORIES = new Set(["configuration", "logged-out", "quota", "busy", "network", "invalid-response", "provider"]);

export async function loadRouting(home) {
  let config;
  try {
    config = JSON.parse(await readFile(path.join(home, "routing.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`Invalid routing.json: ${error.message}`);
  }
  const phases = config.phases ?? {};
  const fallback = config.fallback ?? {};
  for (const [phase, provider] of Object.entries(phases)) {
    if (!PHASES.has(phase)) throw new Error(`Invalid routing.json: unknown phase ${phase}`);
    assertProvider(provider);
  }
  for (const [category, providers] of Object.entries(fallback)) {
    if (!CATEGORIES.has(category)) throw new Error(`Invalid routing.json: unknown failure category ${category}`);
    if (!Array.isArray(providers)) throw new Error(`Invalid routing.json: fallback.${category} must be a list`);
    providers.forEach(assertProvider);
  }
  return { phases, fallback };
}

// Derived only from the recorded plan: none yet → plan; open steps → implement; all done → verify.
// Rejected work goes back to the implementer whatever the plan says.
export function phaseOf(plan, rejected = false) {
  if (rejected) return "implement";
  if (!plan) return "plan";
  return plan.every((step) => step.status === "done") ? "verify" : "implement";
}

export function routeForPhase(routing, phase, current, unavailable) {
  const wanted = routing?.phases[phase];
  if (!wanted || wanted === current || unavailable.has(wanted)) return null;
  return { to: wanted, rule: `phases.${phase}` };
}

export function routeForFailure(routing, category, current, unavailable) {
  const next = routing?.fallback[category]?.find((provider) => provider !== current && !unavailable.has(provider));
  return next ? { to: next, rule: `fallback.${category}` } : null;
}

import { callProvider } from "./providers.js";
import { normalizedProviderFailure } from "./provider-health.js";
import { observableState } from "./workspace.js";

function parseDecision(text) {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Provider did not return a JSON decision");
  const value = JSON.parse(trimmed.slice(start, end + 1));
  if (!value || !["tool", "final"].includes(value.kind)) throw new Error("Invalid provider decision kind");
  return value;
}

function promptFor(task, state) {
  return `You are controlling Everdawn through a policy-gated tool protocol.\nTask: ${task}\n\nObservable portable state (the only transferred state):\n${JSON.stringify(state)}\n\nReturn exactly one JSON object, with no markdown:\n- Tool action: {"kind":"tool","id":"stable-unique-id","tool":"list|search|read|patch|write|move|remove|exec|test|diff|checkpoint","args":{...}}\n- Completion: {"kind":"final","summary":"..."}\n\nUse relative paths. patch args are {"path":"...","old":"exact text","new":"replacement"}. exec/test command is a JSON string array. Never repeat an operation id. Inspect before editing and finish only after checking diff and tests.`;
}

export async function runAgent(run, tools, task, options = {}) {
  const providerCall = options.providerCall ?? callProvider;
  const maxSteps = options.maxSteps ?? 20;
  for (let step = 1; step <= maxSteps; step += 1) {
    const state = await observableState(run);
    const startedAt = Date.now();
    await run.log.append("provider.call.started", { provider: state.provider, step });
    let decision;
    try {
      const raw = await providerCall(state.provider, promptFor(task, state), run.workspace);
      decision = parseDecision(raw);
      await run.log.append("provider.call.completed", { provider: state.provider, step, elapsedMs: Date.now() - startedAt });
    } catch (error) {
      const failure = normalizedProviderFailure(error);
      await run.log.append("provider.call.failed", {
        provider: state.provider,
        step,
        elapsedMs: Date.now() - startedAt,
        category: failure.category,
        error: failure.message,
      });
      throw error;
    }
    await run.log.append("provider.decision", { provider: state.provider, step, decision });
    if (decision.kind === "final") {
      await run.log.append("run.completed", { provider: state.provider, summary: decision.summary ?? "" });
      return { summary: decision.summary ?? "", steps: step };
    }
    if (!decision.id || !decision.tool || typeof decision.args !== "object") {
      throw new Error("Tool decision requires id, tool and args");
    }
    await tools.invoke(decision.tool, decision.args, { operationId: decision.id });
  }
  throw new Error(`Provider exceeded ${maxSteps} steps`);
}

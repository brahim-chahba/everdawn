---
tags:
  - everdawn
  - stage
  - stage-7
stage: 7
version: 0.1.0
state: completed
completed: 2026-12-21
---

# Stage 07 — Intelligence (context, memory, planning, routing)

Matches row 05 "Intelligent Coding Harness" of the evolutionary timeline in [[First-build]]. Built in five slices, each on its own branch, stacked in this order.

| Slice | Branch | Scope | State |
|---|---|---|---|
| 1 | `feat/context-accounting` | Prompt size per provider call; `status` aggregates it | **Done** |
| 2 | `feat/context-budget` | Deterministic context builder fitted to a per-provider budget | **Done** |
| 3 | `feat/planning` | `plan` decision, carried across provider switches | **Done** |
| 4 | `feat/memory` | Global (owner) + per-repository memory, `remember` tool, `memory` CLI | **Done** |
| 5 | `feat/routing` | Phase routing and failure fallback from owner rules | **Done** |

## State

Each prompt fits a per-provider budget. The agent keeps a plan that survives a provider switch. Knowledge persists across runs in layered memory that the agent can only add to for its own repository. Your rules choose the provider by phase and fall back on failure; every choice is logged.

## Accomplished

- **Context accounting.** `provider.call.started` carries `promptChars`, `promptTokens` (estimate: chars/4) and `budgetTokens`. `status` adds `context: {calls, promptTokensTotal, promptTokensLast, promptTokensMax}`.
- **Context budget** (`src/context.js`):
  - The header (run, profile, provider, heads, status) and the plan are always included.
  - The latest tool result gets up to 40% of the remaining room.
  - The diff gets up to half of the rest. Past that, `diffStat` plus a clipped head, marked `diffTruncated`.
  - Events go newest first: in full while half the room lasts, then one-line summaries that keep ids, paths, codes and sizes. The rest is counted in `omittedEvents`.
  - Bookkeeping events (call started/completed, allowed policy decisions, plan updates) are left out.
  - Sizes are measured on the JSON encoding.
  - Budgets: 32k tokens for codex, claude and cloud, 8k for local. Override with `EVERDAWN_<PROVIDER>_CONTEXT_TOKENS`.
  - It is a pure function of the log, the workspace and the budget, so a switched-in provider sees exactly what the previous one would have.
- **Planning.** `{"kind":"plan","steps":[…]}`: 1–20 steps, text up to 300 characters, status `pending|in_progress|done`. Recorded as `plan.updated` and carried in the context header. The final decision reports `openSteps`. A plan is data only: no code path reads it for authorization.
- **Memory** (`src/memory.js`), global plus per-repository, with the repository inheriting the global notes:
  - **Global notes** are written only by the owner: `memory add --global`.
  - **Repository notes** are keyed by the root commit, which `createRun` stores in `run.json` from the owner's source repository.
  - **Agent writes:** only the `remember` tool. It is allowed in edit profiles and up, deduplicated by operation id, limited to 500 characters and 50 notes per scope, and refuses text that matches secret patterns.
  - **In the prompt:** notes are fenced with the run nonce, owner notes first and agent notes labelled UNTRUSTED, within a quarter of the budget, newest first.
  - **Precedence:** owner notes override agent notes; among owner notes, repository notes override global ones.
  - **Owner CLI:** `memory list|add|rm [--global] [--repo path]`.
- **Routing** (`src/routing.js`): rules in `<EVERDAWN_HOME>/routing.json`, validated at the start of a run.
  - The phase comes only from the plan: `plan` until one exists, `implement` while steps are open, `verify` when all are done.
  - Phase changes switch provider through the usual checkpoint.
  - A failure in a configured category falls back to the next listed provider and retries the same step. A provider that failed is not routed to again in that run.
  - Every choice is logged as `routing.decision` with its rule.

## Tools

- `node --test` with scripted providers: fast, deterministic slice tests.
- The CLI e2e test with a scripted OpenAI-compatible local model: the whole pipeline in real processes.
- A throwaway measurement script against a git worktree of the pre-budget commit: before/after prompt sizes.

## Approach

- **Order:** measurement first (slice 1), so every later slice had a number to move.
- **Smallest change per slice:** no new dependencies. Memory is JSON files written atomically, and routing is a validated JSON file.
- **Security rules from Stages 5 and 6 carried over:**
  - New prompt inputs are fenced and untrusted.
  - New writes go through `authorize()`.
  - New owner configuration lives outside every workspace and sandbox.

## Bugs

- Fixed: the latest tool result was embedded as a JSON string inside JSON → double escaping inflated tokens and hid fields from the model → it is now an object when it fits.
- Fixed: clipping measured raw string length → newlines and quotes roughly double under JSON encoding, so prompts could overshoot → clipping now measures the encoded size.
- Fixed (test only): the e2e deleted the cloud keys from the child environment, but the CLI loads the repository's `.env` → **one test run made real cloud calls** → the keys are now set to empty strings, which `.env` loading never overrides.
- Open: a failed or denied tool call still throws and ends the run (unchanged since Stage 3) → the agent cannot correct itself. Fixed in [[08 - Self-correction]].
- Found in Stage 8: the Codex output schema did not allow `plan`, `remember` or `mcp`, so planning and memory could not work on Codex. The scripted tests bypassed the adapter. Fixed in [[08 - Self-correction]].

## Limits

- The token count is a chars/4 estimate; providers' real usage is not captured yet.
- The live before/after run on a real provider has not been done; it needs the owner's go-ahead because it spends credits. The synthetic measurement is below.
- Extension capability scopes have no memory clause, so an extension cannot forbid `remember`; a `pre_tool` hook can still veto it.
- Notes do not expire; the owner prunes them. Secret detection is pattern-based, not exhaustive.
- Phase routing depends on the model planning: a model that never plans stays in the `plan` phase.
- Runs created before this stage have no `repoKey`, so their `remember` is refused.

## Improvements

- Turn tool errors into observations the model can react to (Stage 8).
- Record providers' real token usage where the SDK returns it.
- Optional `memory` capability in extension manifests.

## Upgrades

- Stage 8, the self-correcting agent: the independent verifier seam from [[harness-Everd]] (implementer → checkpoint → verifier → accept or return the defect), plus the evaluation corpus and metrics.
- Stage 9, the multi-agent development system: a task graph with one active writer and parallel read-only reviewers.

## Evidence

- `npm test`: **67/67**, 0 skipped, with the real sandbox (CI mode: 54 pass, 13 skipped).
- `test/context.test.js`:
  - the budget holds at every step;
  - the context is deterministic;
  - old events are compacted;
  - a plan survives a switch;
  - malformed plans are rejected.
- `test/memory.test.js`:
  - validation and secret refusal;
  - repository-only agent writes;
  - fencing and ordering;
  - isolation between repositories;
  - the read-only denial;
  - the scope survives history rewritten inside the workspace;
  - the owner CLI.
- `test/routing.test.js`: validation, phases from the plan, phase switching through checkpoints, fallback with a same-step retry, and no repeat use of a failed provider.
- `test/e2e.test.js`: plan, `remember` (the note is seen fenced in the next prompt) and a cloud → local configuration fallback through the real CLI.
- Measured on a 7-step run that reads a 40 KB file five times, then rewrites it:
  - Before: prompts grew to 121k tokens at step 7, 357k in total.
  - After, claude: flat at about 13k, 84k in total (−77%).
  - After, local: under its 8k budget at every step.

## Next

- Close Stage 4 (local Ollama, live), then agree on the Stage 8 scope: tool errors as observations, the independent verifier, and the evaluation corpus.

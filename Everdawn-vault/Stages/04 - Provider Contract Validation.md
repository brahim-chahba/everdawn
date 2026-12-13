---
tags:
  - everdawn
  - stage
  - provider-validation
  - build-review
stage: 4
version: 0.1.0
state: in-progress
updated: 2026-12-10
---

# Stage 4 — Provider contract validation

## State

SubQ, Codex, and Claude are live-validated and returned healthy on fresh authenticated checks. One read-only run completed Claude → SubQ cloud → Claude → Codex → Claude from portable state with clean checkpoint trees and no provider failures. Provider health diagnostics and normalized failure categories are implemented; the local provider is the final pending validation because no endpoint or model is configured.

## Accomplished

- Configured the direct-cloud adapter to accept the existing local `SUBQ_AI` key and default to SubQ Savant 1.4 at the SubQ OpenAI-compatible endpoint.
- Live-tested SubQ successfully without exposing or committing the credential.
- Isolated Codex subscription OAuth state under `.everdawn/auth/codex` and verified the approved login.
- Live-tested the Codex SDK adapter through the ChatGPT subscription; it returned the requested schema-constrained final decision.
- Kept external-agent environments isolated from API keys and other secret-like variables.
- Authenticated Claude Code through the isolated `.everdawn/auth/claude` subscription profile and live-validated the adapter with API-key variables removed.
- Completed a real Claude → SubQ cloud → Claude provider cycle with a checkpoint before each switch and continuation from the event-sourced portable state.
- Added append-only `provider.call.started`, `provider.call.completed`, and `provider.call.failed` events with provider, step, elapsed milliseconds, and a safe error message.
- Verified that a run interrupted after an accepted edit can resume from portable state, observe the failure, and complete without repeating that edit.
- Expanded deterministic provider coverage while retaining all sandbox and handoff tests.
- Added `health <provider> [--workspace path]`, which performs a minimal authenticated call and reports healthy, logged-out, quota, network, invalid-response, or provider status without exposing credentials.
- Added the same normalized failure category to durable `provider.call.failed` events while preserving the original safe error message.
- Re-ran the formerly blocked live Claude → Codex → Claude checkpoint continuation after Codex health returned healthy.
- Completed fresh authenticated health checks for Claude, Codex, and SubQ cloud; all three returned `healthy`.
- Completed Claude-backed Graphify semantic enrichment with full 27/27-file cache coverage and rebuilt the graph, HTML, report, Canvas, and 297-note Obsidian graph vault.

## Tools

- Graphify — refresh the code-and-document knowledge graph for human and agent navigation.
- OpenAI Codex SDK/CLI — authenticate and validate the subscription-backed Codex path.
- OpenAI SDK — exercise SubQ through its OpenAI-compatible Responses endpoint.
- Node test runner — verify provider contracts and existing harness invariants.

## Approach

Use subscription authentication for external Codex and Claude agents, use the existing SubQ key for the native direct-cloud path, and defer the local model until the end. Credentials remain local and Git-ignored; adapters receive only the environment required for their own authentication mode.

## Bugs

- Fixed: Codex live requests failed with `Invalid schema for response_format` because strict structured output requires every declared property in `required` and explicit properties for nested objects.
- Cause: the original decision schema required only `kind` and allowed arbitrary `args`, which the live API rejects even though the SDK double accepted it.
- Correction: made every top-level decision field required and nullable where conditional, declared the complete tool-argument property set, required those nested fields, and denied undeclared properties. Irrelevant fields are returned as `null`.
- Fixed: provider transport failures previously escaped without a durable event, leaving resumed agents unable to distinguish an interruption from an unattempted call.
- Cause: `runAgent` called the provider directly and only logged a parsed decision after a successful response.
- Correction: surround each call with started/completed/failed events and rethrow the original failure; a regression test resumes the same run and proves the accepted edit remains single-execution.
- Fixed: a root-level one-off Codex diagnostic was discovered by `node --test` and broke the full suite because it imported a superseded helper.
- Correction: preserved the diagnostic under ignored `.everdawn/scratch/`; the canonical suite returned to 15/15 passing.
- Resolved external blocker: Codex had reported an exhausted subscription quota, but the new authenticated health check later returned healthy and the live bidirectional handoff completed successfully.

## Limits

- The local OpenAI-compatible provider is intentionally postponed until the final validation phase.
- Interruption continuation and call latency recording are deterministic-tested, not yet exercised against a deliberately interrupted live provider.
- Normalized token/cost usage remains pending.
- Failure classification is intentionally message/status based because provider SDKs do not expose one shared typed error contract.
- Health checks make one real model request, so they consume provider quota and prove request-path availability rather than guaranteeing future capacity.
- Subscription quotas and provider availability remain external constraints.

## Improvements

- Add a regression assertion for the strict nested Codex schema so future schema edits cannot silently pass doubles and fail live.
- Extend the new call events with model, authentication mode, and normalized usage when the SDK exposes them, without recording secrets or prompts.
- Add a distinct `configuration` health category so a missing local endpoint/model is not grouped with remote provider failures.
- Add an optional no-generation capability probe for compatible backends that expose a model-list endpoint.

## Upgrades

- Add automatic provider failover only after explicit policy, checkpoint, and retry semantics are defined and tested.
- Add per-provider budget and quota controls before sustained autonomous runs.
- Automate the mandatory Graphify refresh and Obsidian review checks in the post-build workflow once generated-artifact handling is stable.

## Evidence

- Codex login log records `Successfully logged in`, and the isolated login-status command exited successfully using `.everdawn/auth/codex`.
- Live Everdawn Codex adapter result: `{"kind":"final","summary":"Codex subscription adapter verified."}`.
- Live SubQ Savant 1.4 smoke request: passed earlier in this Stage 4 build.
- Claude subscription status: logged in through `claude.ai` in the isolated Everdawn config; live adapter returned `Claude live adapter verified.` without `ANTHROPIC_API_KEY`.
- Live handoff run `2026-12-10T21-42-43-975Z-4be0cc`: Claude → cloud → Claude, two checkpointed switches, three completed provider calls, zero failures, clean workspace.
- Fresh authenticated health checks: Claude `healthy` in 7,322 ms; Codex `healthy` in 20,215 ms; SubQ cloud `healthy` in 13,883 ms.
- Local health check correctly failed closed because `EVERDAWN_LOCAL_BASE_URL` and `EVERDAWN_LOCAL_MODEL` are unset; no local backend was assumed or installed.
- Graphify cache: 127 semantic nodes, 138 semantic edges, 3 hyperedges, and 27/27 detected files covered.
- `graphify-out/graph.json`: 267 nodes, 398 edges, and 3 hyperedges after a verified forced full-rebuild write replaced stale prior semantic output.
- `npm test`: 19/19 passing.
- `npm run check`: passed.
- `git diff --check`: passed.
- Recovery regression: one `provider.call.failed` event, completed calls carry integer `elapsedMs`, and the accepted edit has exactly one `tool.result`.
- `test/harness.test.js`
- `test/provider-contract.test.js`
- `src/agent.js`
- `src/providers.js`

## Next

Configure an OpenAI-compatible local endpoint and model, run `health local`, then prove local ↔ Claude checkpoint continuation from portable state. If that passes, close Stage 4 and begin the Stage 5 hardening baseline.

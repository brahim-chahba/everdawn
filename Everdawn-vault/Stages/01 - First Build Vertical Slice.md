---
tags:
  - everdawn
  - stage
  - first-build
stage: 3
version: 0.1.0-local-slice
state: implemented-provider-validation-pending
---

# Stage 3 — First build vertical slice

## State

A local CLI harness implements the first offline vertical slice; live provider end-to-end readiness remains unverified.

## Accomplished

- Disposable Git workspace creation and rollback.
- Four policy profiles: read-only, edit, test, and network-approved.
- Structured filesystem, command, test, diff, checkpoint, and history operations.
- Policy checks for sensitive actions.
- Rootless, network-denied command execution on the current Linux environment.
- Append-only hash-chained event history with tamper detection.
- Checkpoint-before-switch and portable observable-state transfer.
- Deduplication/conflict handling during provider resumption.
- CLI status, history, final diff, test results, and rollback flows.
- Concise manual reimplementation guide in `reimplementation/README.md`.

## Tools

- Node.js — minimal CLI/runtime implementation.
- Git — disposable workspaces, diffs, checkpoints, and rollback.
- Linux user/network namespaces — rootless network isolation.
- Official provider SDK packages — adapter boundaries.
- Node test runner — offline behavioral verification.
- token-saviour and RTK — focused inspection and compressed command output.

## Approach

Implemented the smallest local vertical slice around observable filesystem/Git state, centralized policy, a sandbox boundary, provider adapters, and a canonical event log. Provider switching transfers only checkpoints, patches, summaries, and tool results—not hidden model state.

## Bugs

- Fixed: path traversal and symlink escape risk → enforce workspace containment and reject unsafe symlink targets.
- Fixed: repeated provider operation risk → persist operation IDs and reject conflicting replays.
- Open: no known offline test failure at this checkpoint.

## Limits

- Codex, Claude Agent SDK, cloud OpenAI, and local OpenAI-compatible live calls are not yet credentialed and end-to-end verified.
- Sandbox behavior currently depends on Linux user and network namespaces.
- This is a local CLI slice, not yet the broader autonomous-development ecosystem.

## Improvements

- Add credential-gated adapter contract tests with deterministic fixtures and failure cases.
- Capture latency, token use, retry behavior, and provider-specific error normalization.
- Verify rollback and switch recovery against interrupted live runs.

## Upgrades

- Stronger cross-platform sandbox backends.
- Evaluation suites and reproducible task benchmarks.
- Signed/versioned checkpoints and richer observability.
- Multi-agent orchestration only after the single-agent harness is dependable.

## Evidence

- `test/harness.test.js` covers policy, tamper detection, workspace safety, sandboxing, switching, deduplication, diff/history visibility, and rollback.
- `src/` contains the CLI, agent loop, provider adapters, policy, tools, workspace, event log, and sandbox implementation.
- Verification commands and essential implementation code are documented in `reimplementation/README.md`.

## Next

Run credentialed contract tests against Codex, Claude, cloud OpenAI, and a live local OpenAI-compatible endpoint; record exact failures before modifying the architecture.

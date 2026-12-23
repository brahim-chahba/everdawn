---
tags:
  - everdawn
  - stage
  - stage-8
stage: 8
state: built, live evaluation pending
updated: 2026-12-23
---

# Stage 08 — Self-correction

Row 06 of [[First-build]]. The code is built and tested. **The stage is not complete**: its goal is better live success than the baseline, and no live evaluation has run.

## Accomplished

- **Evaluation** (`src/eval.js`, `evals/corpus.js`): 8 tasks with hidden acceptance checks, each proven to fail as given and pass when solved. Modes: `baseline`, `recover`, `verified`. Live runs need a total token cap; an outage or reached cap aborts without scoring the attempt.
- **Usage and limits:** real token counts from all four adapters, otherwise estimated and marked. `--max-tokens` and `--max-seconds` stop a run cleanly; the reviewer shares the token limit.
- **Recovery:** failed calls, denials and malformed plans go back to the model. Two denials or three identical failures stop the run. Sandbox and log-integrity errors are fatal.
- **Verification** (`src/verify.js`): `run --verify` runs the owner's command on a clean checkpoint copy, then a fresh-context reviewer. At most two repairs, then `verified: false`.

## Bugs

- Fixed (Stage 7 defect): the Codex output schema did not allow `plan`, `remember` or `mcp`. A contract test now requires every allowed tool to be in the schema.

## Limits

- No live run yet, so the effect on quality is unknown, and the new Codex schema has not been tried against the real API.
- Eight small tasks is a smoke-level benchmark: enough to catch regressions, not to claim superiority over other tools.
- Limits are checked between calls, so a call in flight can overshoot.
- Verification copies leave out ignored files such as `node_modules`.
- The owner's `--verify` command runs even when the agent's profile forbids commands. It is always sandboxed and offline.

## Evidence

- `npm test`: 87/87 with the real sandbox; 70 pass, 17 skipped in CI mode.
- Seven safeguards were broken on purpose. Tests caught six; the seventh (fatal errors) got a new test.

## Next

- Owner sets a token cap; run `baseline`, `recover` and `verified`, 3 rounds each. Then decide on Stage 9.

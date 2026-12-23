---
tags:
  - everdawn
  - stage
  - stage-8
stage: 8
state: complete on SubQ, Codex round incomplete
updated: 2026-12-23
---

# Stage 08 — Self-correction

Row 06 of [[First-build]]. Its goal, better live success than the baseline, is met on SubQ (see Live evaluation).

## Accomplished

- **Evaluation** (`src/eval.js`, `evals/corpus.js`): 8 tasks with hidden acceptance checks, each proven to fail as given and pass when solved. Modes: `baseline`, `recover`, `verified`. Live runs need a total token cap; an outage or reached cap aborts without scoring the attempt.
- **Usage and limits:** real token counts from all four adapters, otherwise estimated and marked. `--max-tokens` and `--max-seconds` stop a run cleanly; the reviewer shares the token limit.
- **Recovery:** failed calls, denials and malformed plans go back to the model. Two denials or three identical failures stop the run. Sandbox and log-integrity errors are fatal.
- **Verification** (`src/verify.js`): `run --verify` runs the owner's command on a clean checkpoint copy, then a fresh-context reviewer. At most two repairs, then `verified: false`.

- **Provider calls:** time out after 300 s (`EVERDAWN_PROVIDER_TIMEOUT_SECONDS`) or at the run's time limit. Malformed replies and network failures are retried; three bad calls in a row end the run.

## Live evaluation

SubQ (`subq-savant-1.4`), 2026-12-23, commit `b23b988`, 8 tasks × 3 rounds per mode:

| Mode | Solved | Tokens | Tokens per solved task |
|---|---|---|---|
| baseline | 14/24 (58%) | 180k | 12.8k |
| recover | 23/24 (96%) | 357k | 15.5k |
| verified | 24/24 (100%) | 477k | 19.9k |

- Baseline against recover: p = 0.004 (Fisher exact, treating attempts as independent). Recover against verified: no measurable difference.
- No mode claimed success on a failed task, and the reviewer never rejected a change. **Its value is unproven**; these tasks are too easy to test it.
- Connection drops stopped the run partway. The missing attempts were run later on the same commit; interrupted attempts were not scored.
- Two earlier SubQ comparisons, on older code, are not counted. They exposed the bugs below.

Codex, one round, older code, ended by the account's usage limit: baseline 3/8, recover 4/4, verified 4/4. Not a fair comparison: junk in file paths, probably caused by our output schema, ended all five failed baseline runs.

## After the live evaluation

- **Model selection:** `provider:model` works everywhere a provider does. New `groq` provider, live-checked with three models and once as reviewer of SubQ's work. The Codex and Claude model options are covered by contract tests only.
- **Evaluation flow:** a scorecard per stage, review verdicts checked against the hidden acceptance script, `--resume`, `eval compare`, and a hard task set (`--set hard`).

## Bugs

- Fixed, found live: provider calls had no timeout (one Codex call hung for nine minutes); one malformed reply ended a run; "Connection error." was not recognised as a network failure.
- Fixed, not yet confirmed live: the Codex schema forced twenty argument fields on every action, and Codex wrote junk into `path`. Each kind of action now has its own shape.
- Fixed (older): `patch` expanded `$&` and `$$` in replacement text.
- Fixed (Stage 7 defect): the Codex output schema did not allow `plan`, `remember` or `mcp`. A contract test now requires every allowed tool to be in the schema.

## Limits

- Measured on one model only. The per-action Codex schema has not been tried against the real API.
- A Codex call carries about 13k tokens of its own overhead; one round can exhaust a subscription limit.
- Eight small tasks is a smoke-level benchmark: enough to catch regressions, not to claim superiority over other tools.
- The token limit is checked between calls, so a call in flight can overshoot it.
- Verification copies leave out ignored files such as `node_modules`.
- The owner's `--verify` command runs even when the agent's profile forbids commands. It is always sandboxed and offline.

## Evidence

- `npm test`: 91/91 with the real sandbox.
- Seven safeguards were broken on purpose. Tests caught six; the seventh (fatal errors) got a new test.

## Next

- Confirm the Codex schema live, then finish the Codex round.
- Add harder tasks before Stage 9: recover already solves 96%, so the current set cannot show whether more agents help.

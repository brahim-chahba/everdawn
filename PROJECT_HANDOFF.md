## Active pre-alignment

- **Agent/status:** Claude Code — HANDED OFF (2026-12-23). Next agent may take the baton by rewriting this entry.
- **Result:** Stage 8 Self-correction built on `feat/self-correction`: tool errors as observations, token/time limits, `run --verify`, `everdawn eval`. Also fixes the Codex schema, which blocked `plan`, `remember` and `mcp`. See `Everdawn-vault/Stages/08 - Self-correction.md`.
- **Verified:** `npm test` = 87/87 with the real sandbox; CI mode 70 pass / 17 skip. No live provider run.
- **Scope:** one PR to `main`, after the remaining Stage 7 PRs (`feat/context-budget`, then `feat/memory`).
- **Checkpoint:** Stage 8 beat the baseline live on SubQ (14/24 to 23/24). Next: confirm the new Codex schema live, add harder evaluation tasks, then Stage 9. `EventLog.append` has no lock: add one before any parallel agents. Stage 4 (Ollama) still open. Graphify stale since Stage 7.

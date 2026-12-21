## Active pre-alignment

- **Agent/status:** Claude Code — HANDED OFF (2026-12-21). Next agent may take the baton by rewriting this entry.
- **Result:** Stage 7 Intelligence complete in five stacked branches: `feat/context-accounting` → `feat/context-budget` → `feat/planning` → `feat/memory` → `feat/routing` (docs on the last). Context budget per provider, `plan` decision, global + per-repo memory with `remember` tool and `memory` CLI, `routing.json` phase routing and failure fallback. See `Everdawn-vault/Stages/07 - Intelligence.md`.
- **Verified:** `npm test` = **67/67, 0 skipped** with the real sandbox (Claude container on the Ubuntu ext4 mount); CI mode 54 pass / 13 skip; measured −77% prompt tokens on a 7-step synthetic run.
- **Scope:** merge in order, each with "Create a merge commit". Tests that touch the CLI must blank provider keys (not delete them): the CLI loads the repo `.env`.
- **Checkpoint:** close Stage 4 (Ollama in Ubuntu, live); one live before/after run on a real provider (owner OK, spends credits); then agree Stage 8 (tool errors as observations, independent verifier, eval corpus). Graphify stale for Stage 7 changes.

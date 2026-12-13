## Active pre-alignment

- **Agent/status:** Claude Code — HANDED OFF (2026-12-13). Next agent may take the baton by rewriting this entry.
- **Result:** Stage 6 complete. Slice 4b: `src/hooks.js` runs `pre_plan` (advice into the prompt as fenced untrusted text, or stop) and `pre_tool` (veto only) hooks inside the sandbox from the verified read-only `/extension` copy, 10 s limit, workspace writes discarded (`EVERDAWN_SANDBOX_DISCARD`), fail closed; hooks need an exec-capable profile and command scope, checked before agent runs start.
- **Verified:** Full `npm test` = **50/50, 0 skipped** (twice); CI mode 38 pass / 12 skip; `npm run check`, `git diff --check` pass; discard mutation-checked.
- **Scope:** Local commits on `feat/extension-hooks` (from `main` 6ab78a3), not pushed. One PR to `main`, "Create a merge commit". Always `git branch --show-current` before committing — the tree is shared.
- **Checkpoint:** Close Stage 4: validate the local provider (Ollama on Windows, `EVERDAWN_LOCAL_BASE_URL=http://host.docker.internal:11434/v1`) once the owner installs it. Then agree Stage 7 (Productization) scope with the owner. Graphify stale for `src/`, `test/` and vault changes.

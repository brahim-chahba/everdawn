## Active pre-alignment

- **Agent/status:** Claude Code — HANDED OFF (2026-12-13). Next agent may take the baton by rewriting this entry.
- **Result:** Stage 6 slice 1 done: `src/extensions.js` validates `everdawn-extension.json` strictly, pins a digest over all files plus the manifest (minus its `digest` field), and records `extension.registered` in the run; registration is CLI-only (`extension digest|add`). Stop-reason test assertions now self-diagnose (one unreproduced failure seen).
- **Verified:** Full `npm test` = **33/33, 0 skipped** (twice); CI mode 26 pass / 7 skip; `npm run check`, `git diff --check` pass.
- **Scope:** Local commits on `feat/extension-manifest`, stacked on `test/agent-network-guard` (pushed). Merge queue in order: `fix/nested-repo-checkpoint` → `feat/exec-stop-reason` → `test/agent-network-guard` → this branch, each with "Create a merge commit".
- **Checkpoint:** Stage 6 slice 2 — capability scopes (tool calls checked against the active extension's declared filesystem/commands; extensions can only narrow the profile). Notes: `Everdawn-vault/Stages/06 - Extensibility.md`. Row 17 deferred. Graphify stale for changed `src/`, `test/` and vault files. Overview + diagrams: `Everdawn-vault/Guides/Project Overview and Extensibility.md`, `Everdawn-vault/Attachments/everdawn-*.html` (diagram-design skill, mono-print).

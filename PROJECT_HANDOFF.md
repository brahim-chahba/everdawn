## Active pre-alignment

- **Agent/status:** Claude Code — HANDED OFF (2026-12-13). Next agent may take the baton by rewriting this entry.
- **Result:** Matrix row 12 fixed: `exec` now runs on a RAM copy of the workspace (tmpfs capped at size + `EVERDAWN_SANDBOX_QUOTA_MB`, default 512 MiB); changes sync back with `rsync` after the command, also on failure/timeout; on quota hit nothing is synced and exit is 122. Earlier today: host-git `core.fsmonitor` escape fixed (`6be835e`, merged to `main`).
- **Verified:** Full `npm test` = **25/25, 0 skipped** (real namespaces); `npm run check`, `git diff --check` pass; new quota test failed before the change.
- **Scope:** Local commits on `feat/workspace-disk-quota` (2 commits on top of `main` `3a688e2`), not pushed; open one PR to `main`. `rsync` is now a runtime requirement. Explainer: `Everdawn-vault/Guides/Sandboxing and the Capped RAM Workspace.md`.
- **Checkpoint:** Matrix row 15 (empty nested repo breaks `checkpoint`), then row 16 (timeout/signal observability). Graphify stale for `src/sandbox.sh`, `src/tools.js`, `src/workspace.js`, `test/harness.test.js` and new vault notes — cache-first refresh only those.

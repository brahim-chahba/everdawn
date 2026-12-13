## Active pre-alignment

- **Agent/status:** Claude Code — HANDED OFF (2026-12-13). Next agent may take the baton by rewriting this entry.
- **Result:** Matrix row 15 fixed: `checkpoint` excludes repositories nested in the workspace (an empty one made `git add -A` fail and blocked checkpoints/provider switches for the rest of the run) and records them as `nestedRepos` in `checkpoint.created`; unreadable directories are skipped like `git add` does; `rollback` uses `git clean -ffdx` so nested repos are removed. Row 12 (capped RAM workspace) is on `feat/workspace-disk-quota`.
- **Verified:** Full `npm test` = **26/26, 0 skipped** (real namespaces); `npm run check`, `git diff --check` pass; new test fails without the fix; an unreadable directory still checkpoints.
- **Scope:** Local commits on `fix/nested-repo-checkpoint`, stacked on `feat/workspace-disk-quota` (pushed, PR pending). Merge that PR first (rebase), then open this one against `main`.
- **Checkpoint:** Matrix row 16 — explicit stop reason (timeout / CPU limit / signal / quota) in `exec` results and events. Graphify stale for `src/sandbox.sh`, `src/tools.js`, `src/workspace.js`, `test/harness.test.js` and new vault notes.

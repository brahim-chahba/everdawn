## Active pre-alignment

- **Agent/status:** Claude Code — took over from Mercury (mib) on 2026-12-13; recovery complete, awaiting WSL verification and commit
- **Result:** The shared-mount merge had reverted Mercury's Stage 4/5 edits to tracked files. They were restored from `/workspace/Everdawn-harness.rar` on branch `recover/stage4-5` (providers, agent, cli, sandbox.sh, harness tests, package files, handoff, vault home/timeline). Re-gated the "remain observable" test with `sandboxTest` (Mercury's copy predated 098353b).
- **Verified:** In the Claude Code container (no `unshare`), `EVERDAWN_SKIP_SANDBOX=1 npm test` = 18 pass / 4 skip / 0 fail; `npm run check` and `git diff --check` pass. Full 22/22 must be run on Ubuntu/WSL.
- **Scope:** No new behavior; restoration only. Not yet committed.
- **Checkpoint:** Run `npm test` on WSL (expect 22/22), commit the branch, then build the Stage 5 threat/evidence matrix and pick its first uncovered high-impact threat. Local-provider validation still needs an owner-supplied endpoint/model. `graphify-out/` reflects the Dec 11 tree (matches restored code).

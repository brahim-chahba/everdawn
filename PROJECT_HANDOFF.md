## Active pre-alignment

- **Agent/status:** Claude Code — HOLDS BATON (2026-12-21), Stage 7 Intelligence (context, memory, planning, routing). Mercury: do not edit `src/` or `test/` until handed off.
- **Result:** Compatibility pass. Node minimum corrected to 22 (dependencies require it; `>=20` was wrong). `npm run check` now covers every `src/*.js` + `sandbox.sh` (was only `cli.js`). New `npm run doctor` verifies a machine (Node, tools, user namespaces, one real sandbox start). New `test/e2e.test.js` drives one full agent run through the real CLI with skill, MCP, both hooks, scopes, switch and rollback active together.
- **Verified:** Full `npm test` = **51/51, 0 skipped** (twice); CI mode 38 pass / 13 skip; `npm run doctor` all ok here; e2e and doctor failure paths checked.
- **Scope:** `chore/compat-checks` stacked on `feat/extension-hooks` (pushed, PR pending). Merge hooks first, then this, both with "Create a merge commit". Not verifiable from the Claude container: the owner's Ubuntu host, Mercury's container, GitHub CI results — run `npm run doctor && npm test` there.
- **Checkpoint:** Close Stage 4 (local Ollama) when the owner installs it; then agree Stage 7 (Productization) scope. Graphify stale for `src/`, `test/`, `scripts/` and vault changes.

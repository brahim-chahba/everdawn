---
tags:
  - everdawn
  - build-review
  - stage-5
  - security
  - graphify
stage: 5
state: in-progress
updated: 2026-12-11
---

# Stage 5 adversarial evaluation and Graphify review

## What we completed

- Proved repository prompt injection cannot elevate a `read-only` run into a write-capable run.
- Proved the sandbox does not inherit a host-side secret-like environment variable.
- Proved an isolated command cannot read a known file outside its mounted workspace, even when given the exact host path.
- Proved the default network-denied sandbox cannot connect to the cloud-metadata address `169.254.169.254:80`.
- Removed inherited capabilities, enabled `no_new_privs`, and proved mount/device-node attempts fail.
- Proved writes outside the workspace either fail or disappear with the isolated sandbox instance.
- Enforced deterministic ceilings for CPU time, address space, single-file size, open files, process count, wall time, and captured output.
- Preserved the existing rootless user namespace, isolated filesystem, writable workspace, and general network-denial checks.
- Re-verified provider interruption recovery, normalized failure logging, provider contracts, path containment, and observable history.
- Completed a cache-first Graphify refresh and rebuilt its JSON, report, HTML, Canvas, and Obsidian graph notes.

## Verified evidence

- Harness suite: **12/12 passed**, including the capability, persistence, and resource-ceiling slices.
- Full `npm test`: **22/22 passed**.
- `npm run check`: passed.
- `git diff --check`: passed.
- Graphify corpus: **29 files**, approximately **28,423 words**.
- Semantic cache after the bounded refresh: **29/29 hits**, **0 uncached files**, 161 semantic nodes, 173 semantic edges, and 2 hyperedges.
- Final graph: **303 nodes**, **431 edges**, **35 communities**, and **2 hyperedges**.
- Visual outputs: `graphify-out/graph.html`, `graphify-out/obsidian/graph.canvas`, and 338 generated Markdown graph notes.
- Query benchmark: approximately **13.9× fewer tokens per query** than rereading the full corpus.

## Problems encountered

1. The requested host-file and metadata checks were already present in the interrupted working tree but had not been validated or documented as completed.
2. The Graphify worker completed a bounded semantic fragment while the handoff was edited again, making the handoff cache entry stale once more.
3. Existing Graphify labels no longer described the same communities after reclustering; reusing labels by numeric ID would have produced misleading navigation.
4. Graphify's overwrite protection had previously left `graph.json` stale, so output existence alone was not enough evidence of a successful refresh.
5. Capability removal and resource limits had to be applied inside the isolated root because limits inherited from the host shell were not a reliable security boundary.
6. `RLIMIT_FSIZE` limits each file, not aggregate workspace growth; total disk quota remains an explicit release-baseline gap.
7. The local provider remains unvalidated because no reachable OpenAI-compatible endpoint and model are configured.

## How we solved them

- Inspected the interrupted diff before editing and treated the existing boundary tests as unverified work rather than recreating them.
- Ran the focused harness test first, then the complete suite, syntax check, and diff-whitespace check.
- Validated the worker's semantic JSON for duplicate IDs, dangling edges, and confidence ranges before caching it.
- Rechecked the semantic cache after the final handoff edit; all 29 detected files then resolved from cache, so no repeated semantic extraction was needed.
- Re-extracted code structure locally, merged it with the semantic cache, reclustered the graph, and relabeled all 35 communities from their current members instead of carrying stale numeric labels forward.
- Generated new JSON, HTML, Canvas, and Obsidian outputs beside the old artifacts, validated node/edge/community counts, then replaced the generated outputs atomically.
- Reopened `graph.json` and verified 303 nodes, 431 links, and 2 hyperedges before benchmarking or reporting the result.
- Added `setpriv` before command execution to remove capability sets and lock `no_new_privs`, then applied `prlimit` inside the sandbox boundary.
- Added direct behavior tests for failed mount/device creation, ephemeral `/tmp`, read-only system paths, exact inherited limits, and bounded output instead of treating command configuration as proof.

## Graphify findings

- `ToolRunner` remains the largest runtime hub with 18 edges; `main()` follows with 15.
- The **Stage 5 Adversarial Evaluation** community now connects prompt-injection resistance, host-file isolation, metadata denial, secret exclusion, provider recovery, and handoff evidence.
- No import cycles were detected.
- **Cache-First Graphify** remains the weakest broad community at cohesion 0.06; this mostly reflects generated artifacts and review workflow, not a proven production-code defect.
- The graph still reports many weakly connected symbols, so future enrichment should add evidence-linked security and stage-contract relationships rather than generic concepts.

## Future improvements and proposals

1. Create the Stage 5 threat/evidence matrix mapping each threat to its enforcement boundary, test, expected event, and remaining platform assumption.
2. Add a bounded aggregate workspace-disk quota or post-command quota check; the current 64 MiB limit is per file.
3. Decide and test the release behavior for resource-limit terminations so event history distinguishes timeout, signal, and quota failures.
4. Keep Graphify cache-first: extract only changed files, validate fragments before cache writes, and reopen persisted outputs before reporting counts.
5. Keep the local-provider gate open until the owner supplies or starts a compatible endpoint; do not substitute an unrequested runtime.
6. Update `PROJECT_HANDOFF.md` at each major progress checkpoint so Codex, Claude, and other agents can resume without repeating work.

## Next checkpoint

Build the Stage 5 threat/evidence matrix from the existing executable checks, then use its first uncovered high-impact threat to choose the next smallest production/test slice. Keep aggregate disk quota and resource-termination observability explicit release-baseline gaps.

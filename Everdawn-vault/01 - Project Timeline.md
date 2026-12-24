---
tags:
  - everdawn
  - timeline
status: active
---

# Everdawn project timeline

| Stage | State | Canonical note | Outcome |
|---|---|---|---|
| 0. Initial research | Complete | [[deep-research-report]] | Established the technical landscape, security model, provider abstraction, and implementation options. |
| 1. Reviewed foundation | Complete | [[harness-Everd]] | Reframed the research into the owner-reviewed base for Everdawn. |
| 2. First-build specification | Complete | [[First-build]] | Defined the 12-capability local CLI vertical slice. |
| 3. First build | Implemented; external provider E2E pending | [[01 - First Build Vertical Slice]] | Built and locally verified the minimum harness slice. |
| 4. Provider contract validation | In progress | [[04 - Provider Contract Validation]] | SubQ, Codex, and Claude are healthy and live-validated; Claude ↔ cloud and Claude ↔ Codex checkpoint continuation passed. Local-provider configuration is the final open validation. |
| 5. Hardening and release baseline | Complete (egress accepted risk) | [[05 - Hardening and Release Baseline]] | Git-config escape closed, RAM disk quota, nested-repo-safe checkpoints, unforgeable stop reasons, agent network guard; matrix closed. |
| 6. Extensibility | Complete | [[06 - Extensibility]] | Manifest + digest pinning, capability scopes, fenced untrusted skills, sandboxed MCP client, sandboxed veto-only lifecycle hooks. |
| 7. Intelligence | Complete | [[07 - Intelligence]] | Per-provider context budget (−77% prompt tokens on a measured run), plans that survive provider switches, layered global + per-repo memory (agent writes repo scope only), owner-ruled phase routing and failure fallback. |
| 8. Self-correction | Complete on SubQ; Codex round incomplete | [[08 - Self-correction]] | Tool errors fed back with stop rules, token/time limits, tests-then-reviewer verification with bounded repairs, 8-task evaluation corpus. Live on SubQ: baseline 14/24, recover 23/24, verified 24/24. |
| 9. Multi-agent development | Built; benefit not shown | [[09 - Multi-agent]] | Done: locked event log, one writer per run, planner → writer → reviewer and tester. On two larger tasks all setups solved everything and the team used about 32% more tokens, so a single agent stays the default. With a reviewer, Haiku repaired all 4 wrong versions it had called finished (3/3 solved; alone also 3/3). Open: the two harder tasks for the team. |
| 10. Productization | Planned | — | TUI, daemon, IDE client, remote runners, stronger isolation, organization policy. |

## Current position

Stages 5–7 are complete. Stage 7 added context budgets, plans, layered memory and routing; full suite 67/67 with real namespaces. Stage numbering now follows the evolutionary timeline in [[First-build]] (row 05 = Stage 7 here). Stage 8 met its goal on SubQ (baseline 14/24, recover 23/24); the Codex round is incomplete. Stage 9's pipeline is built, but the larger tasks have not shown a benefit over one agent. Next: finish that comparison. Open: Stage 4's local-provider validation (Ollama, now in Ubuntu).

## Note convention

Stage notes are numbered chronologically and stored in `Stages/`. Update this page only after the relevant evidence has been checked.

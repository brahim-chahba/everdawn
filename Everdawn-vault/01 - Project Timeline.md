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
| 7. Productization | Not started | — | Roadmap: TUI, daemon, IDE client, remote runners, stronger isolation, organization policy — scope to agree with the owner. |

## Current position

Stages 5 and 6 are complete. Extensions are pinned, can only narrow a run, reach the AI only as fenced untrusted text, and all extension code runs only inside the sandbox. Full suite 50/50 with real namespaces. Open: Stage 4's local-provider validation (Ollama on Windows, deferred by the owner); then agree the Stage 7 scope.

## Note convention

Stage notes are numbered chronologically and stored in `Stages/`. Update this page only after the relevant evidence has been checked.

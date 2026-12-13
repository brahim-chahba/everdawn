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
| 6. Extensibility | Not started | — | Skill/plugin manifests, MCP client, version pinning, capability scopes, lifecycle hooks (roadmap in [[harness-Everd]]). |

## Current position

Stage 5 is complete: every threat in the [[05 - Threat Evidence Matrix|threat/evidence matrix]] has an executable check or is an owner-accepted risk (unfiltered egress for human-approved commands). The full suite is 28/28 with real namespaces. Local-provider validation (Stage 4) is deferred by the owner. Next: agree the first Stage 6 (Extensibility) slice.

## Note convention

Stage notes are numbered chronologically and stored in `Stages/`. Update this page only after the relevant evidence has been checked.

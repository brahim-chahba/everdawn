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
| 6. Extensibility | In progress (slice 1 of 4 done) | [[06 - Extensibility]] | Extension manifest + digest pinning (contents and manifest), strict validation, CLI-only registration. Next: capability scopes. |

## Current position

Stage 5 is complete (egress for human-approved commands is an owner-accepted risk). Stage 6 slice 1 is done: extensions are validated strictly, pinned by a digest over their files and manifest, and registered only through the CLI. Full suite 33/33 with real namespaces. Next: slice 2, capability scopes. Local-provider validation (Stage 4) is deferred by the owner.

## Note convention

Stage notes are numbered chronologically and stored in `Stages/`. Update this page only after the relevant evidence has been checked.

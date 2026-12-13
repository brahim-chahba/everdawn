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
| 5. Hardening and release baseline | In progress | [[2026-12-11 - Stage 5 Adversarial Evaluation and Graphify Review]] | Prompt-injection, secret, host-file, metadata, privileged-operation, persistence, and resource-ceiling checks pass; the threat/evidence matrix and aggregate disk control remain open. |

## Current position

The local vertical slice and all four adapter boundaries pass deterministic checks. SubQ, Codex, and Claude are live-validated, and portable checkpoint continuation passed across provider switches. Stage 5 now enforces capability removal, `no_new_privs`, isolated non-workspace persistence, deterministic process limits, and capped output; the full suite is 22/22. Next build the threat/evidence matrix and use its first uncovered high-impact threat to choose the smallest release-baseline slice. Local-provider validation remains blocked on an owner-supplied compatible endpoint and model.

## Note convention

Stage notes are numbered chronologically and stored in `Stages/`. Update this page only after the relevant evidence has been checked.

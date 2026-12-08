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
| 4. Provider contract validation | Next | _Create from [[Stage Completion]]_ | Validate Codex, Claude, cloud OpenAI, and local OpenAI-compatible adapters against live endpoints. |
| 5. Hardening and release baseline | Planned | _Create from [[Stage Completion]]_ | Close discovered gaps, run security/evaluation suites, and establish a versioned baseline. |

## Current position

The local vertical slice exists and its offline tests pass. The next gate is credentialed end-to-end provider validation; provider readiness must not be claimed before that evidence exists.

## Note convention

Stage notes are numbered chronologically and stored in `Stages/`. Update this page only after the relevant evidence has been checked.

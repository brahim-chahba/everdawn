---
tags:
  - everdawn
  - stage-5
  - security
stage: 5
state: in-progress
updated: 2026-12-13
---

# Stage 5 threat/evidence matrix

Each row maps a threat to its enforcement boundary and the executable check that proves it. Test names refer to `test/harness.test.js`. "Sandbox" tests need unprivileged user namespaces (skipped with `EVERDAWN_SKIP_SANDBOX=1`).

| # | Threat | Boundary | Evidence | Assumption | Status |
|---|---|---|---|---|---|
| 1 | Prompt injection elevates a read-only run | `authorize()` before `tool.request` (`policy.js`) | *repository prompt injection cannot elevate a read-only run* | — | Covered |
| 2 | File tools escape via `..` or symlinks | `safePath()` (`tools.js`) | *paths cannot escape through traversal or symlinks* | — | Covered |
| 3 | **Host git runs workspace-controlled `.git/config` written by file tools** (edit profile → host code execution) | `safePath()` denies any `.git` component | *file tools cannot touch git metadata that host-side git would execute* | — | **Fixed 2026-12-13** |
| 4 | **Same, written by sandboxed `exec`** into top-level `.git` | `.git` bind-mounted read-only (`sandbox.sh`) | *sandboxed commands cannot plant host-side git execution* | userns | **Fixed 2026-12-13** |
| 5 | **Same, via a nested repo** (`sub/.git/config`) that host `git add/status` descends into | host `git()` passes `-c core.fsmonitor=false` (inherited by child git) | same test, nested case | git honours `-c` over repo config | **Fixed 2026-12-13** |
| 6 | Sandboxed command reads host files | user+mount ns, tmpfs root, chroot | *commands run rootlessly…* (host path → ENOENT) | userns; Docker needs `seccomp=unconfined` | Covered |
| 7 | Host secrets leak via environment | `env -i` | same test (`EVERDAWN_EVAL_SECRET` absent) | — | Covered |
| 8 | Network exfiltration / cloud metadata | net namespace (default deny); `network-approved` shares the host network | same test (1.1.1.1, 169.254.169.254) | rootless filtering needs `passt` (pasta) + `nftables` in the image | Deny path covered. **Owner decision 2026-12-13:** approved runs get the whole internet, minus a user-specified block list; link-local/metadata (`169.254.0.0/16`) always blocked. **Not yet enforced.** |
| 9 | Privilege escalation (mount, mknod, caps) | `setpriv` drops caps, `no_new_privs` | *privileged operations are denied…* | — | Covered |
| 10 | Persistence outside workspace | ephemeral tmpfs root; ro `/usr`, `/etc` | same test | — | Covered |
| 11 | CPU / memory / fd / process / time / output exhaustion | `prlimit` (CPU soft 60 / hard 61), `timeout -s KILL` (`EVERDAWN_SANDBOX_TIMEOUT_S`, 60), `limited()` | *commands inherit deterministic resource ceilings…* | — | Covered |
| 12 | Disk exhaustion of the host (workspace lives on host disk) | `exec` runs on a RAM copy (tmpfs) capped at size + `EVERDAWN_SANDBOX_QUOTA_MB` (512); quota hit → exit 122, nothing synced back | *workspace writes are capped in RAM and discarded when the quota is exceeded* | userns; RAM available for the cap | **Fixed 2026-12-13** |
| 13 | Checkpoint/history tampering from `exec` | `.git` read-only (row 4) | covered indirectly by row 4 | — | Covered |
| 14 | Event log tampering | hash chain; log outside sandbox mount | *event log is append-only and hash chained* | host user trusted (no external anchor) | Covered |
| 15 | Nested repo created in the workspace (empty ones made `git add -A` fail) blocks checkpoints and provider switches | `checkpoint` excludes nested repos and records them as `nestedRepos`; unreadable dirs skipped like `git add`; rollback uses `clean -ffdx` so nested repos are removed | *nested repositories do not block checkpoints, provider switches or rollback* | nested repos are not snapshotted (by design) | **Fixed 2026-12-13** |
| 16 | Resource-limit stops indistinguishable in history (timeout vs CPU vs signal) | sandbox reports `stopReason` (`exit`, `timeout`, `cpu-limit`, `file-size-limit`, `killed`, `signal`, `quota`, `sandbox-error`) on fd 3, closed for the command; timeout confirmed by elapsed time measured outside the command | *exec results record why a command stopped* | — | **Fixed 2026-12-13** |
| 17 | Local provider unvalidated | — | — | needs owner endpoint/model | Open |

## Next smallest slice

Stage 5 code gaps (rows 3–5, 12, 15, 16) are closed. Row 8: implement the owner's network policy (whole internet, user block list, metadata always blocked) once the owner picks the enforcement approach and adds the needed packages to the images. Row 17: local provider deferred by owner (Ollama on Windows, reached at `http://host.docker.internal:11434/v1`). How the sandbox works: [[Sandboxing and the Capped RAM Workspace]].

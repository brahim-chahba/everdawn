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
| 8 | Network exfiltration / cloud metadata | net namespace by default; network only for a single human-typed `tool … --approve-network` command in the `network-approved` profile; autonomous `run` never gets network | *commands run rootlessly…* (deny path); *autonomous runs never get network, even with --approve-network on the CLI* | approved commands share the host network (internet, host, LAN, metadata reachable) | **Accepted risk (owner, 2026-12-13).** Revisit if autonomous runs need network or the harness runs on a cloud host (then: `pasta` + `nftables` block list). |
| 9 | Privilege escalation (mount, mknod, caps) | `setpriv` drops caps, `no_new_privs` | *privileged operations are denied…* | — | Covered |
| 10 | Persistence outside workspace | ephemeral tmpfs root; ro `/usr`, `/etc` | same test | — | Covered |
| 11 | CPU / memory / fd / process / time / output exhaustion | `prlimit` (CPU soft 60 / hard 61), `timeout -s KILL` (`EVERDAWN_SANDBOX_TIMEOUT_S`, 60), `limited()` | *commands inherit deterministic resource ceilings…* | — | Covered |
| 12 | Disk exhaustion of the host (workspace lives on host disk) | `exec` runs on a RAM copy (tmpfs) capped at size + `EVERDAWN_SANDBOX_QUOTA_MB` (512); quota hit → exit 122, nothing synced back | *workspace writes are capped in RAM and discarded when the quota is exceeded* | userns; RAM available for the cap | **Fixed 2026-12-13** |
| 13 | Checkpoint/history tampering from `exec` | `.git` read-only (row 4) | covered indirectly by row 4 | — | Covered |
| 14 | Event log tampering | hash chain; log outside sandbox mount | *event log is append-only and hash chained* | host user trusted (no external anchor) | Covered |
| 15 | Nested repo created in the workspace (empty ones made `git add -A` fail) blocks checkpoints and provider switches | `checkpoint` excludes nested repos and records them as `nestedRepos`; unreadable dirs skipped like `git add`; rollback uses `clean -ffdx` so nested repos are removed | *nested repositories do not block checkpoints, provider switches or rollback* | nested repos are not snapshotted (by design) | **Fixed 2026-12-13** |
| 16 | Resource-limit stops indistinguishable in history (timeout vs CPU vs signal) | sandbox reports `stopReason` (`exit`, `timeout`, `cpu-limit`, `file-size-limit`, `killed`, `signal`, `quota`, `sandbox-error`) on fd 3, closed for the command; timeout confirmed by elapsed time measured outside the command | *exec results record why a command stopped* | — | **Fixed 2026-12-13** |
| 17 | Local provider unvalidated | — | — | needs owner endpoint/model | Open |
| 18 | Memory poisoning: an agent (steered by a malicious repo) saves notes that steer later runs | `remember` writes repository scope only; global notes are owner-only (CLI); notes fenced with the run nonce, agent notes labelled UNTRUSTED, owner notes outrank them; no note reaches policy | `test/memory.test.js` *the agent remembers into its repository only…* | the model honours fencing (same as skills) | **Mitigated 2026-12-21** (Stage 7) |
| 19 | Cross-repository memory: a sandboxed command rewrites workspace history to read or poison another repo's memory | memory key is the source repo's root commit, fixed in `run.json` at creation; never derived from the workspace | `test/memory.test.js` *…the scope is fixed at run creation* | `run.json` lives outside the sandbox | **Covered 2026-12-21** |
| 20 | Secrets persisted into memory | pattern refusal (private keys, AWS, GitHub, OpenAI-style, Slack, Google keys, `password=`-style), 500-char cap, files mode 0600 | `test/memory.test.js` *notes are validated…* | patterns are not exhaustive | Mitigated |
| 21 | Agent changes its own provider routing | rules live in `<EVERDAWN_HOME>/routing.json`, outside every workspace and sandbox; validated at run start; every choice logged with its rule | `test/routing.test.js` | host user trusted | Covered |
| 22 | Agent uses error feedback to probe the policy | two denials per run stop it; integrity and sandbox errors are never fed back | `test/self-correction.test.js` *one denial is reported…*, *a broken sandbox ends the run…* | — | Covered (Stage 8) |
| 23 | Reviewer is steered by repository text, or alters the work | tests decide first; reviewer works on a disposable copy with four read tools and no memory; an error is never acceptance | *a reviewer that breaks or tries to write never counts as acceptance* | a fooled reviewer can still accept bad work that passes the tests | Mitigated (Stage 8) |
| 24 | Agent games the evaluation (early exit 0, planted link at the script path) | hidden script prints a random nonce after its last assertion; path removed and recreated exclusively | *eval scores results by hidden acceptance…*, *…never writes through a planted link* | solution code runs in the same process, so a hostile one could read the nonce | Mitigated (Stage 8) |
| 25 | Parallel agents corrupt the event log, or two commands change one run at once | per-file queue and lock with a verifiable owner; one writer per run, refused at once | `test/concurrency.test.js` | a lock left by another host needs manual deletion | Covered (Stage 9) |
| 26 | A helper agent changes the work, gains rights, or approves without checking | disposable copies; tool list narrows the run's profile; both checkers must accept; a tester's verdict needs a command it ran | `test/team.test.js` *only the writer can change the run…*, *both checkers must accept…* | a tester can still run a check that proves little | Mitigated (Stage 9) |
| 27 | **Sandboxed command runs a program on the host through a submodule**: a `filter` in `sub/.git/config` ran when host `git status` or `git diff` entered the submodule (needs a repository with a submodule entry and a profile that allows `exec`) | host `git()` always passes `--ignore-submodules=dirty` to `status` and `diff`; no `-c` option stops it | `test/team.test.js` *a submodule's own config never runs a program on the host* | other git commands that enter submodules must not be added on the host | **Fixed 2026-12-24** |
| 28 | Writer hides a change from tests and checkers by turning a tracked folder into a nested repository, and still gets `verified: true` | verification refuses work with nested repositories | *work that a nested repository hides from the checkers is refused* | ignored files are not in the checkers' copy either | **Fixed 2026-12-24** |

## Status

Stage 5 matrix closed: every row is covered, fixed, or an owner-accepted risk (row 8). Row 17 (local provider) belongs to Stage 4 and is deferred by the owner. Rows 18–21 were added in Stage 7 ([[07 - Intelligence]]). How the sandbox works: [[Sandboxing and the Capped RAM Workspace]].

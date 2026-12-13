---
tags:
  - everdawn
  - stage
stage: 5
version:
state: completed
completed: 2026-12-13
---

# Stage 05 — Hardening and release baseline

## State

The sandbox and host-side tooling enforce every threat in the [[05 - Threat Evidence Matrix|threat/evidence matrix]] with an executable check, except unfiltered egress for human-approved commands, which the owner accepted as a risk.

## Accomplished

- Closed a host code-execution escape: host `git` ran `core.fsmonitor` from workspace-controlled config (write tool, sandboxed `exec`, nested repos).
- Capped sandbox disk use with a RAM workspace (`EVERDAWN_SANDBOX_QUOTA_MB`, 512); quota hits discard changes (exit 122).
- Checkpoints, provider switches and rollback survive nested repositories and unreadable directories.
- Every `exec` result records an unforgeable `stopReason` (timeout, cpu-limit, file-size-limit, killed, signal, quota, sandbox-error, exit).
- Locked in that autonomous runs never get network access.
- Built the threat/evidence matrix and a sandbox guide: [[Sandboxing and the Capped RAM Workspace]].

## Tools

- Rootless namespaces (`unshare`, `setpriv`, `prlimit`, tmpfs) — enforcement without root.
- Proof-of-concept scripts before each fix — confirm the threat is real, not theoretical.
- Mutation checks — confirm each new test fails when its guarantee is removed.

## Approach

- For each matrix gap: reproduce, write a failing test, apply the smallest fix, run the full suite with real namespaces, commit code and docs separately.

## Bugs

- Fixed: host git executed planted `core.fsmonitor` → workspace `.git` writable and nested repos trusted → deny `.git` in file tools, read-only `.git` in the sandbox, `-c core.fsmonitor=false` for host git.
- Fixed: empty nested repo broke checkpoints → `git add -A` refuses repos without commits → exclude nested repos, record them, `clean -ffdx` on rollback.
- Fixed (found during the work): directory walk crashed on `chmod 000` directories → skip unreadable directories like `git add`.
- Fixed: timeout and CPU limit indistinguishable → both SIGKILL (137) → CPU soft/hard 60/61 and elapsed time measured outside the command.

## Limits

- Approved commands have unfiltered egress, including host, LAN and metadata (accepted risk).
- The quota uses RAM; each command copies the workspace in and out.
- Local provider not live-validated (Stage 4, deferred by owner).
- GitHub-hosted CI skips the 7 namespace tests; the full suite runs in the Claude Code container and on WSL.

## Improvements

- Refresh Graphify for the changed source, test and vault files.

## Upgrades

- Egress block list with `pasta` + `nftables` if autonomous network or cloud hosting is ever needed.

## Evidence

- Full `npm test`: 28/28, 0 skipped (real namespaces); CI mode 21 pass / 7 skip; `npm run check`, `git diff --check` pass.
- Commits: `6be835e` (git escape), `cd5f263` (RAM quota), `51b8859` (nested repos), `5d562bd` (stop reasons), plus the network-guard test.

## Next

- Stage 6 — Extensibility: agree the first slice with the owner.

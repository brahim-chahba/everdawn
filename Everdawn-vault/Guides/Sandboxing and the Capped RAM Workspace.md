---
tags:
  - everdawn
  - security
  - guide
updated: 2026-12-13
---

# Sandboxing and the capped RAM workspace

## The one-line version

Every `exec`/`test` command runs inside a throwaway mini-Linux that can see only a **RAM copy** of the workspace, has no network, no secrets and no privileges, and is killed if it uses too much CPU, memory, time, or space. The real workspace is updated only after the command finishes.

## What happens when the agent runs a command

```
agent asks: exec ["npm","test"]
   │
   ▼
1. Policy gate ─── profile must allow exec (read-only / edit cannot)
   │
   ▼
2. New namespaces (unshare) ─── own users, mounts, processes, network
   │
   ▼
3. Private root filesystem (tmpfs, deleted afterwards)
   │    /usr, /etc ......... host copies, READ-ONLY
   │    /tmp ............... empty, wiped afterwards
   │    /dev ............... only null, zero, random, urandom
   │    /workspace ......... RAM copy, size-capped  ◄── new
   │    /workspace/.git .... real .git, READ-ONLY
   ▼
4. chroot + empty environment ─── host files and env secrets invisible
   │
   ▼
5. Drop privileges (setpriv) ─── no capabilities, no_new_privs
   │
   ▼
6. Resource limits (prlimit + timeout) ─── then the command runs
   │
   ▼
7. Afterwards: quota hit? ── yes → discard everything, exit 122
                         └─ no  → copy changes back to the real workspace
```

## Each layer and what it stops

| Layer | Mechanism | Stops |
|---|---|---|
| Policy | `authorize()` in `src/policy.js` | A read-only or edit run executing commands at all |
| User namespace | `unshare --user --map-root-user` | "root" inside is just your normal user outside, with no real power |
| Mount namespace + chroot | private tmpfs root | Reading or writing host files (`/home`, `~/.ssh`, the source repo) |
| PID namespace | `unshare --pid` | Seeing or signalling host processes |
| Network namespace | `unshare --net` (unless `network-approved` + explicit approval) | Exfiltration, downloading payloads, cloud metadata (`169.254.169.254`) |
| Clean environment | `env -i` | Leaking API keys and tokens from environment variables |
| Capabilities | `setpriv --bounding-set=-all --no-new-privs` | `mount`, `mknod`, setuid tricks |
| Resource limits | `prlimit`, `timeout -s KILL` | CPU 60 s (hard 61 s), memory 2 GiB, one file 64 MiB, 256 open files, 256 processes, 60 s wall time |
| Output cap | `limited()` in `src/tools.js` | Flooding the agent or the log (64 KiB per stream) |
| Read-only `.git` + host git hardening | bind mount + `git -c core.fsmonitor=false` | Planting git config that the **host** would execute (the 2026-12-13 fix) |
| **Capped RAM workspace** | size-limited `tmpfs` | **Filling the host disk** |

## What "capped RAM workspace" means

- **tmpfs** is a filesystem that lives in memory instead of on disk.
- It is mounted with a fixed **size**. When it is full, every write fails with `No space left on device`, exactly like a full disk, but nothing reaches your real disk.
- **Size = current workspace size (without `.git`) + 512 MiB.** The command can therefore add at most 512 MiB.

Why this is needed: the 64 MiB limit is per file. Without a total cap, a loop writing many 60 MB files could fill tens of GB in 60 seconds and break WSL, git, and Mercury.

Why not cap the disk directly: a size-capped *disk* mount (loop device, quotas) needs real root. tmpfs size limits work rootlessly. This was tested before choosing.

## Outcomes

Every `exec`/`test` result and its `tool.result` event carry a `stopReason`, so the history says *why* a command ended, not just a number.

- **Why not just the exit code:** a wall-clock timeout and a self-inflicted `kill -9` both give 137. The sandbox measures elapsed time itself, outside the command, and only calls it `timeout` if the limit really passed.
- **Why it cannot be faked:** the reason travels on a private channel (file descriptor 3) that is closed before the command starts. Printing "timeout" to stdout or stderr changes nothing.

| What happened | `stopReason` | Exit code | Real workspace |
|---|---|---|---|
| Finished (success or normal failure, e.g. tests fail) | `exit` | its own (0, 1, …) | Changes copied back |
| Ran past the wall-clock limit (60 s) | `timeout` | 137 | Changes copied back, so partial work is kept |
| Used more than 60 s of CPU | `cpu-limit` | 152 | Changes copied back |
| Wrote a single file over 64 MiB | `file-size-limit` | 153 | Changes copied back |
| Killed by SIGKILL before the time limit (e.g. memory killer, itself) | `killed` | 137 | Changes copied back |
| Crashed or killed by another signal (e.g. segfault) | `signal` | 128 + signal | Changes copied back |
| **Hit the quota** | `quota` | **122** + `sandbox: workspace quota exceeded` | **Nothing copied back**, so the workspace is unchanged |
| Sandbox could not start (bad setting, missing tool) | `sandbox-error` | non-zero | Untouched |

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `EVERDAWN_SANDBOX_QUOTA_MB` | `512` | Extra space a command may use (whole MiB) |
| `EVERDAWN_SANDBOX_TIMEOUT_S` | `60` | Wall-clock limit per command (whole seconds, at least 1) |
| `EVERDAWN_SANDBOX_EXTENSION_DIR` | unset | Set by the MCP client and hooks: a verified extension copy mounted read-only at `/extension` |
| `EVERDAWN_SANDBOX_DISCARD` | `0` | Set to `1` by hooks: workspace writes are thrown away instead of synced back |

Requires `rsync` on the host (`sandbox: rsync is required`, exit 69, if missing).

## Costs and limits

- **RAM:** a running command can use up to workspace size + 512 MiB of memory. In Docker this counts toward the container's memory limit.
- **Copy time:** the workspace is copied in and synced back on every command, proportional to its size (large `node_modules` makes this slower).
- **Detection rule:** finishing with less than 1 MiB free is treated as hitting the quota.
- **Not covered:** a `network-approved` run can still reach the whole internet, with no egress filter. See the [[05 - Threat Evidence Matrix|threat matrix]].

---
tags:
  - everdawn
  - guide
  - overview
updated: 2026-12-13
---

# Project overview and extensibility

Diagrams (open in a browser; from Ubuntu: `explorer.exe "$(wslpath -w <file>)"`):

- `Attachments/everdawn-architecture.html`: the system today and its trust boundaries
- `Attachments/everdawn-next-steps.html`: the next five steps

## What Everdawn is

A command-line harness that lets an AI agent work on a copy of your repository **safely**. The AI only *proposes* actions; Everdawn decides whether each one is allowed, runs commands in an isolated sandbox, and records everything in a tamper-evident log. You can switch AI provider mid-task (Codex, Claude, cloud, local) and roll back to any checkpoint.

## Requirements and checking a machine

- **Node 22+** (the `openai` and `claude-code` dependencies require it), git, rsync, and util-linux/coreutils (`unshare`, `setpriv`, `prlimit`, `timeout`, `chroot`, `mount`).
- The sandbox needs unprivileged user namespaces: Docker containers need `security_opt: [seccomp=unconfined]`; Ubuntu 24.04+ may need `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`.

```bash
npm run doctor   # checks all of the above and starts the sandbox once
npm run check    # syntax of every module + sandbox.sh
npm test         # 51 tests, including one end-to-end run through the CLI
```

Where the full suite runs: the Claude Code container and Ubuntu (WSL) run all 51; GitHub CI and containers without user namespaces run with `EVERDAWN_SKIP_SANDBOX=1` (38 run, 13 sandbox tests skipped).

## What we have done

| Stage | Result |
|---|---|
| 0–3 | Research, reviewed design, first working CLI slice |
| 4 | Codex, Claude and cloud providers validated live; local provider deferred |
| 5 | Hardening complete. Closed a host code-execution escape through git config, capped sandbox disk use in RAM (512 MiB), made checkpoints survive nested repos, recorded an unforgeable stop reason for every command, and proved the agent can never get network on its own. Unfiltered egress for human-approved commands is an accepted risk. |
| 6 (slice 1) | Extension manifests with digest pinning, CLI-only registration |

Tests: 33/33 with real sandbox namespaces. Details: [[05 - Threat Evidence Matrix]], [[Sandboxing and the Capped RAM Workspace]].

## How the system fits together (diagram 1)

1. **You** start a task with the CLI.
2. The **agent loop** sends the AI provider a prompt and gets back one decision: a tool call or "done".
3. Every tool call goes through the **policy gate**. The run's profile decides what is allowed (`read-only`, `edit`, `test`, `network-approved`).
4. Allowed commands run in the **sandbox**: a throwaway mini-Linux with no network, no host files, no privileges, a RAM copy of the workspace and a read-only `.git`.
5. Everything is written to the **run store**: a git clone with checkpoints and a hash-chained event log.

## Extensibility: what and why

**Extensions** add abilities to the agent: a *skill* (instructions, like `SKILL.md`), *hooks* (code that runs at moments such as "before planning"), and later *MCP servers* (external tool providers).

The design rule: **extensions are untrusted until proven otherwise.** An extension could carry malicious instructions ("ignore the policy") or code. So Everdawn:

- **pins** each extension by a digest, so a modified copy is rejected;
- makes it **declare** what it needs (files, commands, network, secrets);
- lets it only **narrow** what the run allows, never widen it;
- keeps its text **marked as untrusted** when it reaches the AI;
- runs its code **only inside the sandbox**.

## The manifest

Each extension folder contains `everdawn-extension.json`:

| Field | Meaning | Example |
|---|---|---|
| `id` | Unique reverse-DNS name | `org.example.refactor` |
| `version` | Semantic version | `1.4.2` |
| `digest` | SHA-256 of all files **and** the manifest (minus this field) | `sha256:…` from `extension digest` |
| `publisher`, `source` | Who made it, where it came from | `org.example`, `local://…` |
| `trust` | Review level | `untrusted` · `reviewed` · `trusted` |
| `capabilities.filesystem` | Paths it may read / write | `write: ["workspace/src/**"]` |
| `capabilities.commands` | Commands it may run | `["npm"]` |
| `capabilities.network.allow` | Hosts it may reach | `[]` |
| `capabilities.secrets` | Secrets it may use | `[]` |
| `entrypoints` | Its skill file and hooks | `skill: "SKILL.md"` |
| `requires_approval` | Actions needing your explicit OK | `["filesystem.remove"]` |

Using it:

```bash
node src/cli.js extension digest ./my-extension          # 1. compute the digest
#                                                         # 2. paste it into the manifest
node src/cli.js extension add <run-id> ./my-extension    # 3. validate, verify, record
```

Capabilities are **enforced** on every tool call (slice 2), skills reach the AI as fenced untrusted text (slice 3), MCP servers run only in the sandbox (slice 4a), and lifecycle hooks run sandboxed and can only veto (slice 4b). Details: [[06 - Extensibility]].

## Next steps (diagram 2)

Status 2026-12-13: steps 01–04 are **done** (Stage 6 complete); next is 05 (local provider). The diagram shows the plan as drawn after slice 1.

| # | Step | What it adds |
|---|---|---|
| 01 | **Capability scopes** | Every tool call while an extension is active is checked against its manifest; it can only narrow the profile |
| 02 | Skill text in prompt | `SKILL.md` reaches the AI marked as untrusted, with its origin shown |
| 03 | MCP client | Tools from MCP servers pass the same policy gate as built-in tools |
| 04 | Sandboxed hooks | Lifecycle hooks run only inside the sandbox |
| 05 | Local provider | Validate Ollama on Windows (`host.docker.internal:11434`) to close Stage 4 |

Housekeeping between steps: merge the PR queue, refresh Graphify for changed files.

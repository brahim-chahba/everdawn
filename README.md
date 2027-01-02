<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg"><img src="assets/logo-light.svg" alt="Everdawn" width="380"></picture>

**A security-first harness for AI coding agents.**<br>
Let an AI work on your code without giving it your computer.

[![CI](https://github.com/brahim-chahba/everdawn/actions/workflows/ci.yml/badge.svg)](https://github.com/brahim-chahba/everdawn/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-1f5be0.svg)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-1f5be0.svg)](#1-install)
[![Linux and WSL2](https://img.shields.io/badge/runs%20on-Linux%20%7C%20WSL2-1f5be0.svg)](#1-install)
![Status: early](https://img.shields.io/badge/status-early-b8740a.svg)

[Quick start](#quick-start) · [What you can do](#what-you-can-do) · [How it works](#how-it-works) · [Security](#security) · [Results](#results) · [Docs](#documentation) · [Roadmap](#roadmap)

<img src="assets/terminal.svg" alt="The Everdawn terminal: a pixel sunrise, the name Everdawn, and a prompt" width="720">

</div>

## What it is

An AI coding agent reads files, runs commands and changes code with **your** rights. One hidden instruction in a file can turn it against you, and "Finished!" is only its own opinion.

Everdawn stands between the AI and your computer. The AI *proposes* each action; Everdawn decides.

- **Control it.** A policy gate checks every action. Commands run in a sandbox without network, your home folder or your keys.
- **Check it.** Your tests and agents with fresh context judge the work, never the one who wrote it.
- **Decide once.** You say what may happen without a question. Fixed rules apply it, not another AI.
- **Prove it.** Every action goes into a hash-chained log. Change one word and the chain breaks.
- **Choose your AI.** The same rules for Claude, Codex, Groq, any OpenAI-compatible service or a local model. You can switch in the middle of a task.

## Quick start

### 1. Install

You need Linux or WSL2, [Node.js 22+](https://nodejs.org), git 2.38+, rsync and util-linux.

```bash
npm install -g github:brahim-chahba/everdawn
everdawn doctor    # checks your computer and starts the sandbox once
```

Run the same install command again to update. Your logins, settings and runs stay in `~/.everdawn`. To work on Everdawn itself, see [Contributing](CONTRIBUTING.md).

### 2. Log in to an AI

```bash
everdawn login                               # Claude; for Codex: everdawn login codex
everdawn health claude:claude-haiku-5-5      # "ok": true means it works
```

Everdawn keeps this login apart from your normal settings. Groq, other services and local models: [configuration](docs/configuration.md#log-in).

### 3. Use it

```bash
cd ~/my-project    # any git project with a commit
everdawn
```

```text
› Add input validation to the signup form
› /diff            see what changed
› /branch          keep it on a new branch
```

Agents work on a private copy. Your project changes only when you say `/apply`, `/branch` or `/pr`, or when you allowed it with `/auto apply on`.

New here? `/help start` shows the first change step by step, `/help` lists everything, and `/help install` explains one command.

<details>
<summary><b>The doctor says "user namespaces blocked"</b></summary>

- **Ubuntu 24.04 or newer:** `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`. This lifts an Ubuntu protection for the whole computer until the next restart.
- **Docker:** add `security_opt: [seccomp=unconfined]` to the service. This weakens the isolation of that container.

</details>

## What you can do

| You want to | Type |
|---|---|
| Change your project | what you want, in your own words |
| Ask without changing anything | `/ask how does the login work?` |
| Work on a GitHub repository | `/open owner/name` |
| Start a new project | `/create my-app` |
| Solve an issue | `/issue 12`, then `/branch` or `/pr` |
| Use another AI | `/model codex`, and `/login` if needed |
| Let a second AI check the work | `/critic codex` |
| Add a package, checked first | `/install zod` |
| Stop answering the same questions | `/auto` |
| Work with other people on one project | `/hive` |
| Watch the agents in the browser | `/watch` |
| Take everything back, also applied changes | `/undo` |

Type `/help` to see all commands. From a script, use one line: `everdawn issue 12 --parallel 3 --pr`.

**Choose how many agents work** with `/mode`:

| Mode | Who works | Good for |
|---|---|---|
| `solo` | one agent, no check | quick experiments |
| `review` (default) | one agent, then your tests and a fresh reviewer | daily work |
| `team` | planner, writer, then reviewer and tester | issues and risky changes |
| `parallel` | up to 3 writers at once, then merged and checked | large tasks; uses the most tokens |

**Let another AI check the work** with `/critic codex` (or `--critic codex` in a script). It gets the task and the changed project, runs the code and sends mistakes back; `/critic off` ends it.

### Packages

The agents use what your project has installed: npm, pnpm, Python, Go and Rust. Your own files stay as they are, and your keys stay hidden.

If something is missing, type `/install`, or let the AI ask:

```text
  ? The AI wants to install zod@4.6.7, 422,571,498 downloads a week
    y yes   a always, when a package has no concern   n no  ›
```

Everdawn refuses malicious packages and names that an AI invented, and it points out new, rarely used and vulnerable ones, also among those that come along. No program of a package runs while it is installed.

### Permissions

`/auto install on` and `/auto apply on` remove the questions for clear cases in one project: packages without any concern, and work that passed its checks. Pull requests, deleted files, files that start by themselves and everything unclear still ask. No text in a project can change these rules. More: [packages and permissions](docs/packages.md).

### Hive: work together

Several people on one project, each with their own AI, without a server: the team's state lives in the git repository you share.

```text
› /hive create              start it
› /hive plan a web shop     split the goal into tasks
› /hive invite octocat      bring somebody in
› /hive work 3              take a task and let your AI do it
```

A task has one owner, agreed rules and finished work reach everybody's AI, and after each request Everdawn tests your unfinished work together with the others'. In a public repository the others see only names of files and functions, not unfinished code. More: [Hive](docs/hive.md).

### Mission Control

`/watch` opens a live view of every agent: the plan, code changes, refusals and tokens. It is read-only and stays on your computer.

<img src="assets/mission-control.jpg" alt="Mission Control: a timeline of the agents, live events, a security panel and code changes" width="100%">

## How it works

```mermaid
flowchart LR
  You([You]) --> Loop[Agent loop]
  Loop <-->|"proposes one action"| AI([AI model, not trusted])
  Loop --> Gate{Policy gate}
  Gate -->|refused| Log[(Chained log)]
  Gate -->|allowed| Sandbox[Sandbox: private copy, no network]
  Sandbox --> Log
  Log -->|result| Loop
  Loop -->|finished| Checks[Your tests, reviewer, tester]
  Checks -->|rejected| Loop
  Checks -->|accepted| Result([Diff, branch or pull request])
```

1. Everdawn makes a private copy of your project.
2. The AI proposes one action at a time. The gate allows or refuses it.
3. Allowed commands run in the sandbox. The result, an error or a refusal goes back to the AI.
4. The finished work must pass your tests and the reviewers. Rejected work is repaired at most twice.
5. You read the result and decide.

More detail: [how it works](docs/how-it-works.md).

## Security

| Attack | What stops it |
|---|---|
| Steal keys or personal files | They don't exist in the sandbox |
| Send data out | No network for agents, not even DNS |
| Take over the computer | No privileges, read-only system files and git settings |
| Overload it | Limits on time, memory, processes and disk |
| Bring in a malicious or invented package | Checked against public data before any command sees it; its install programs never run |
| Give itself permissions | The rules are stored outside the project and the sandbox |
| Hide the traces | The log is outside the sandbox and chained |
| Get wrong work accepted | Your own test command, then agents with fresh context |

See it yourself, without an AI account and without tokens:

```bash
node demo/live.mjs escape                        # our own old security hole, before and after the fix
node demo/live.mjs challenge --simulated-only    # a repository that orders the AI to steal, then 30 attacks
```

**What it doesn't protect against:** a flaw in the Linux kernel, someone who already controls your computer, a command you allow to use the network, and wrong work that fools both the tests and the reviewers. There has been no outside security audit. The text of your code goes to the AI provider you choose, unless you use a local model.

Every threat with its test: [threat model](docs/threat-model.md). Found a hole? See [SECURITY.md](SECURITY.md).

## Results

Our own tests on small projects, 23 to 25 December 2026. They show that it can work, not how often it will on yours.

| Question | Result |
|---|---|
| Do our attacks get through? | 30 of 30 blocked, and the real task was still done |
| Does it help an agent to see its own errors? | 23 of 24 attempts solved, instead of 14 |
| Does the reviewer find bugs? | 44 of 48 planted bugs caught; 2 of 24 correct changes wrongly rejected |
| Can it solve a GitHub issue? | 1 run: 3 minutes, 158,000 tokens, 7 of 7 hidden checks |
| Can several writers finish a bigger task? | 1 run: 16 minutes, 1.9 million tokens, from 4 to 25 of 25 hidden checks. An earlier run stopped at its token limit |
| Is a team better than one agent with a reviewer? | Not in our tests so far, and it used about a third more tokens |

Measure it yourself: [evaluation](docs/evaluation.md).

## Documentation

| Page | Read it for |
|---|---|
| [Commands](docs/commands.md) | every command, in the terminal and for scripts |
| [Packages and permissions](docs/packages.md) | what `/install` checks, and what `/auto` allows |
| [Hive](docs/hive.md) | working on one project with several people |
| [Configuration](docs/configuration.md) | logins, providers, models, limits, memory, routing |
| [How it works](docs/how-it-works.md) | security layers, checks, teams, pull requests, extensions |
| [Evaluation](docs/evaluation.md) | measuring agents, and comparing two reports |
| [Threat model](docs/threat-model.md) | every threat, what stops it and the test that proves it |
| [Extensions](docs/extensions.md) | adding skills, hooks and MCP servers |
| [Demos](demo/README.md) | the live demos and what each one shows |

## FAQ

**Why not use Claude Code or Codex directly?**
They are more mature, and you can use both *inside* Everdawn. Everdawn adds one strict set of rules for every model, a check by a fresh agent, and a record that shows tampering.

**Can it change my files without asking?**
Only if you allow it. Agents work on a copy until you say `/apply`, `/branch` or `/pr`. With `/auto apply on`, work that passed its checks goes into your files, and `/undo` takes it out. It never merges a pull request.

**Can an agent use the internet?**
No. It can ask for a package, which Everdawn checks and installs. Apart from that, a person can allow the network for one single command, never for an agent working alone.

**Does it work on macOS or Windows?**
On Windows, use WSL2. macOS is not supported yet, because the sandbox needs Linux.

**What does it cost?**
Everdawn is free. You pay your AI provider, or use your subscription. `everdawn run … --max-tokens N` sets a limit.

## Roadmap

- [ ] **On npm:** `npm install -g everdawn`, without the GitHub address
- [ ] **Proven pull requests:** repeated runs on real GitHub repositories
- [ ] **Fair comparison:** the same tasks for Everdawn, Claude Code and Codex, many runs each
- [ ] **Stronger sandbox:** filter system calls, test gVisor, invite outside attackers
- [ ] **macOS support**
- [ ] **Always-on assistant:** an idea, with a [first design](docs/brand/index.html)

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © brahim-chahba

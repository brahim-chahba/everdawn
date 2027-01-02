# Commands

[README](../README.md) · [Commands](commands.md) · [Packages and permissions](packages.md) · [Configuration](configuration.md) · [Hive](hive.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

## In the terminal

Run `everdawn` in a git project, then type a request or a command. Tab completes commands.

| Command | What it does |
|---|---|
| `/open <owner/name, address or folder>` | Work on another project; downloads it from GitHub if needed |
| `/create <folder>` | Start a new, empty project |
| `/ask <question>` | Ask about the project; nothing is changed |
| `/mode [solo\|review\|team\|parallel]` | How many agents work, and who checks |
| `/model [provider:model]` | Which AI does the work |
| `/hive [command]` | Work on this project with other people: [Hive](hive.md) |
| `/critic [provider:model\|off]` | Which AI checks the finished work, by running it |
| `/login [claude\|codex]` | Sign in to that AI |
| `/tests [command]` | The command that must pass, for example `npm test` |
| `/install [names] [--dev] [--in folder]` | Add packages, checked first; without names, what the project lists: [packages](packages.md) |
| `/auto [install\|apply] [on\|off]` | What Everdawn may do without asking: [permissions](packages.md#work-without-questions) |
| `/issue <address, number or file>` | Solve an issue and prepare a branch |
| `/diff` | What changed so far |
| `/apply` | Put the changes into your project's files |
| `/branch [name]` | Put the changes on a new branch |
| `/pr` | Push that branch and open a pull request |
| `/undo` | Throw away all changes of this session, also applied ones |
| `/demo <name>` | Show what Everdawn can do, on example projects |
| `/watch` | Open Mission Control in the browser |
| `/runs`, `/resume <number>`, `/new` | Earlier sessions, continue one, start fresh |
| `/help [command or topic]` | The list of commands, or one of them with examples. Topics: `start`, `safety`, `packages`, `permissions`, `problems` |
| `/exit` | Leave |

Ctrl+C stops the agents; twice leaves.

## On the command line

| Command | Purpose |
|---|---|
| `help [command or topic]` | The same help as in the terminal |
| `join [owner/name, address or folder]` | Join the [hive](hive.md) of a project |
| `create <repo> [--profile …] [--provider …]` | New run on a private clone |
| `run <id> <task> [--max-steps N] [--max-tokens N] [--max-seconds N]` | Autonomous agent loop, stopped at its limits. In `--max-tokens`, a token read from the provider's cache counts as a tenth |
| `run … --verify '["npm","test"]' [--verify-provider …] [--no-review]` | Same, but finished work must pass your tests and an independent review |
| `run … --critic provider[:model]`, `issue … --critic …` | The model you name does the checking and runs the work; add `--verify` for your own tests (needs `--profile test`) |
| `run … --team [--plan-provider …] [--verify-provider …] [--test-provider …]` | A planner, one writer, and a reviewer and a tester in parallel (needs `--profile test`) |
| `run … --parallel 2-4` | Several writers at the same time, on top of `--team` or `--verify` |
| `issue <address, number or file.md> [--repo path] [--parallel N] [--pr]` | The whole team solves an issue and puts the result on a branch |
| `deliver <id> [--branch name] [--pr]` | Put a finished run on a new branch, or in a pull request |
| `watch [--port N]` | Mission Control in the browser |
| `eval`, `eval --live --provider … --max-tokens N [--mode …] [--repeat N] [--set core\|hard\|large\|expert]` | Check the evaluation tasks; measure an agent on them |
| `eval compare a.json b.json` | Compare two reports |
| `eval review --provider … --max-tokens N` | Test whether a model catches known bugs as reviewer |
| `tool <id> <tool> '<json>' [--approve-network] [--approve action,…]` | One manual, human-approved tool call |
| `status`, `history`, `switch`, `rollback`, `runs` | Inspect and control runs |
| `doctor` | Check that this computer can run Everdawn and its sandbox |
| `login [claude\|codex]` | Sign in; Claude if you name none |
| `health <provider>` | Live provider check |
| `extension digest <dir>`, `extension add <id> <dir>` | Pin and register an extension |
| `memory list`, `memory add <text> [--global]`, `memory rm <note-id> [--global]` | See and manage memory (current repo, or `--repo path`) |

### Step by step

```bash
everdawn create path/to/repo --profile test --provider claude   # prints a run id
everdawn run <run-id> "add input validation to the signup form"
everdawn status <run-id>           # files changed, diff, recent events, prompt sizes
everdawn switch <run-id> codex     # continue with another provider
everdawn rollback <run-id>         # back to the baseline checkpoint
```

## Where your work is

Every run works on its own git clone under `.everdawn/runs/<id>/`. Your repository changes only when you ask for the result: `deliver` adds a branch and leaves your files and the current branch alone, and `/apply` in the terminal changes your files.

The `.everdawn` folder is in your home folder, or in the clone if you run Everdawn from one. Set `EVERDAWN_HOME` to use another one. A `.everdawn` folder inside a project is never used, because the project could be hostile.

## Mission Control

`everdawn watch` serves it at http://localhost:4173: each agent's state, the plan, events, code changes, refusals and tokens, read from the event log. It is read-only and answers only this computer.

Inside a container, publish the port to `127.0.0.1` only and add `--host 0.0.0.0`. Other computers that reach the port could read your code.

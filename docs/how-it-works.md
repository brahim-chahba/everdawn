# How it works

[README](../README.md) · [Commands](commands.md) · [Configuration](configuration.md) · [Hive](hive.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

## Security layers

| Layer | Guarantee |
|---|---|
| Profiles (`read-only`, `edit`, `test`, `network-approved`) | Which tools a run may use at all |
| Approvals | Network and sensitive actions need a human `--approve…` on a single manual command; autonomous runs never get them |
| Sandbox | Commands run rootless with no network, no host files, no capabilities, CPU/memory/file/process/time limits and a RAM workspace capped at size + 512 MiB |
| Host git hardening | Workspace-controlled git config can never execute on the host |
| Event log | Append-only and hash-chained; every decision, call and result is recorded with a stop reason |

## Installed packages

Commands in the sandbox use the packages you have installed: `node_modules` (also in the folders of a monorepo, and from pnpm), `vendor`, Python environments such as `.venv`, and a Node or Python from a version manager. Install them as usual, in your project's folder.

- **Your files stay as they are.** What a command writes into these folders lands in memory and is gone afterwards.
- **No internet.** The agents cannot download anything. If a package is missing, they name it; install it and ask again.
- **Servers can be tested.** The sandbox has a `localhost` of its own, which reaches neither your computer nor the internet.

Checked with Express, React with Vite and Vitest, Jest with TypeScript, Next.js, SQLite and sharp, npm workspaces, pnpm, and FastAPI with NumPy. Not supported yet: Yarn Plug'n'Play, the package caches of Go and Rust, and tests that start a browser or a database outside the project. On Linux before 5.11 packages can only be read, which stops Vite.

## Self-correction

A failed or denied tool call is reported back to the agent. Two denials, or the same failure three times, stop the run; a broken sandbox or event log stops it at once.

`read` takes `path`, or `paths` for up to 12 files in one step. Each file is still checked and logged on its own.

In command output, the agent sees how many tests passed instead of a line for each; everything else, failures included, stays as it is. Output that is too long loses its middle, not its end. The event log keeps up to 64 KiB of each stream as it was.

## Verification

With `--verify`, your command runs first, sandboxed and offline, on a clean copy of the finished work. If it passes, a reviewer with fresh context and read-only tools accepts the change or lists defects. Rejected work goes back for at most two repairs, then the run reports `verified: false` and exits with code 1. It may take 5 minutes; `EVERDAWN_SANDBOX_TIMEOUT_S` changes that. With `--no-review`, nobody notices if the agent weakened your tests.

With `--critic provider[:model]`, or `/critic` in the chat, you choose the model that checks. It does every check: without a team it takes the place of the reviewer, but it also writes and runs its own checks, like the tester below; in a team it is both the reviewer and the tester. It sees the task and the changed project, so that provider receives your code too. A model that checks its own work misses what it misunderstood: in our test, a critic on the writer's model accepted 5 of 6 wrong solutions and cost 39 % more. Whether another model finds more is not measured yet.

## Team

With `--team`, a planner first reads a copy of the repository and drafts the plan. One writer, the same agent as without `--team`, does the work. Then a reviewer (reads) and a tester (writes and runs its own checks) judge the result at the same time, each in its own disposable copy, and both must accept. They see the task and the files, not the plan or the writer's steps. A tester's verdict counts only after it has run a command, and a reviewer can accept only after reading a file. If the planner fails, the writer works without a plan; if a checker fails, the work is not accepted. All agents share the run's limits and can never do more than its profile allows; `status` lists what each one spent. `--verify` can be added to run your own tests first.

## Parallel writers

With `--parallel`, the planner splits the work into parts and names the files of each. Parts without a common file or dependency are written at the same time, each by its own writer in its own copy, and merged with git in the order they finish. If two parts collide, the later one is done again on top of the merged work. Then one writer, the lead, checks that the pieces fit and finishes what is missing, and the usual checks follow. It costs more tokens than one writer.

## One conversation

While a run works with Claude, Everdawn continues one conversation and sends only what happened since the last reply. Claude then reads the earlier part from its cache, at a fraction of the price, and does not think it through again. The event log stays the source of truth: after a provider switch, a failed call or a full context budget, the next prompt holds the whole state again. Every helper has its own conversation, so a reviewer never sees the writer's.

## Issues and pull requests

The text of an issue is untrusted and reaches the agents fenced as such. `--pr` needs the GitHub command line tool `gh`, logged in. A pull request is opened only for the exact version that passed its checks, never if it changes files that programs run or obey by themselves (CI workflows, `.claude/`, `.vscode/`, `AGENTS.md`…), and never merged by Everdawn. A branch is still made for such work, with a warning that names the files. Its text shows the evidence from the event log. The test command is found for npm projects; name it with `--verify` for others.

## Extensions

Extensions add skills, lifecycle hooks and MCP servers, and are **untrusted until proven otherwise**:

- **Pinned** by a SHA-256 digest over all files and the manifest; any change is rejected.
- **Scoped**: each declares the files, commands and network it needs and can only *narrow* what a run allows.
- **Fenced**: skill text reaches the model as marked untrusted input with its origin shown.
- **Sandboxed**: MCP servers and hooks run only inside the sandbox from verified, read-only copies; hooks can veto but never grant.

How to write one: [extensions](extensions.md).

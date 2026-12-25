# Everdawn

A local, policy-gated, provider-portable harness for AI software agents.

The AI only *proposes* actions. Everdawn decides whether each one is allowed, runs commands in a rootless sandbox, and records everything in a hash-chained event log. You can switch AI provider mid-task (Codex, Claude, an OpenAI-compatible cloud API, or a local model) and roll back to any checkpoint.

Everdawn is the foundation for a larger goal: a multi-agent software-engineering ecosystem that is secure by construction and measured by tests rather than claims.

## Status

Stages 0–8 of the roadmap are built: a working CLI, five provider adapters, a hardened sandbox, a secure extension system, memory and routing, and an agent that corrects and checks its own work. Stage 9, several agents on one run, is built, now with up to four writers at the same time and from an issue to a pull request. A team has not beaten a single agent in our measurements, and parallel writers have not been measured yet, so both stay optional. 135 tests, including one end-to-end agent run through the CLI. See it work: `node demo/live.mjs` ([demo guide](demo/README.md)).

## Requirements

- Linux (or WSL2), **Node.js 22+**, git 2.38+, rsync, util-linux and coreutils
- Unprivileged user namespaces for the sandbox. In Docker, add `security_opt: [seccomp=unconfined]`; Ubuntu 24.04+ may need `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`.

```bash
npm ci
npm run doctor   # checks Node, tools and user namespaces, and starts the sandbox once
npm test         # full suite; on machines without user namespaces: EVERDAWN_SKIP_SANDBOX=1 npm test
```

## Quick start

Go to a project that is a git repository and talk to Everdawn:

```bash
npm link            # once, in this folder: makes the command `everdawn` available
cd ~/my-project
everdawn
```

Type what you want in plain words. `/open owner/name` downloads a repository from GitHub and works on it, `/open <folder>` uses one you have, and `/create <folder>` starts a new one; no issue is needed. `/demo` shows the live demos. `/help` lists the commands: `/mode` (solo, review, team or parallel), `/issue`, `/diff`, `/apply`, `/branch`, `/pr`, `/undo`, `/watch` and more. Ctrl+C stops the agents, twice leaves. Your project changes only when you say `/apply`, `/branch` or `/pr`.

Give it an issue instead:

```bash
everdawn open you/project                                        # talk about a repository on GitHub, no issue needed
everdawn issue https://github.com/you/project/issues/12          # or a number, or a Markdown file; result: a new local branch
everdawn issue 12 --parallel 3 --pr                              # three writers, then push and open a pull request
```

Or step by step:

```bash
node src/cli.js create path/to/repo --profile test --provider claude   # prints a run id
node src/cli.js run <run-id> "add input validation to the signup form"
node src/cli.js status <run-id>           # files changed, diff, recent events, prompt sizes
node src/cli.js switch <run-id> codex     # continue with another provider
node src/cli.js rollback <run-id>         # back to the baseline checkpoint
```

Watch it live: `node src/cli.js watch` in a second terminal serves Mission Control at http://localhost:4173: each agent's state, the plan, events, code changes, refusals and tokens, read from the event log. It is read-only and answers only this computer. Inside a container, publish the port to `127.0.0.1` only and add `--host 0.0.0.0`; other computers that reach the port could read your code.

Every run works on its own git clone under `.everdawn/runs/<id>/`. Your repository changes only when you ask for the result: `deliver` adds a branch and leaves your files and the current branch alone, and `/apply` in the terminal changes your files.

Where the data is: `EVERDAWN_HOME` if set, else `.everdawn` in the current folder, else `.everdawn` in the folder where Everdawn is installed.

| Command | Purpose |
|---|---|
| `create <repo> [--profile …] [--provider …]` | New run on a private clone |
| `run <id> <task> [--max-steps N] [--max-tokens N] [--max-seconds N]` | Autonomous agent loop, stopped at its limits |
| `run … --verify '["npm","test"]' [--verify-provider …] [--no-review]` | Same, but finished work must pass your tests and an independent review |
| `run … --team [--plan-provider …] [--verify-provider …] [--test-provider …]` | A planner, one writer, and a reviewer and a tester in parallel (needs `--profile test`) |
| `run … --parallel 2-4` | Several writers at the same time, on top of `--team` or `--verify` |
| `issue <address, number or file.md> [--repo path] [--parallel N] [--pr]` | The whole team solves an issue and puts the result on a branch |
| `deliver <id> [--branch name] [--pr]` | Put a finished run on a new branch, or in a pull request |
| `watch [--port N]` | Mission Control in the browser |
| `eval`, `eval --live --provider … --max-tokens N [--mode …] [--repeat N] [--set core|hard|large]` | Check the evaluation tasks; measure an agent on them |
| `eval compare a.json b.json` | Compare two reports |
| `eval review --provider … --max-tokens N` | Test whether a model catches known bugs as reviewer |
| `tool <id> <tool> '<json>' [--approve-network] [--approve action,…]` | One manual, human-approved tool call |
| `status`, `history`, `switch`, `rollback`, `runs` | Inspect and control runs |
| `health <provider>` | Live provider check |
| `extension digest <dir>`, `extension add <id> <dir>` | Pin and register an extension |
| `memory list`, `memory add <text> [--global]`, `memory rm <note-id> [--global]` | See and manage memory (current repo, or `--repo path`) |

Providers: `codex` and `claude` use their official SDKs; `cloud` uses an OpenAI-compatible Responses API (`EVERDAWN_CLOUD_API_KEY` or `OPENAI_API_KEY`, `EVERDAWN_CLOUD_MODEL`, optional `EVERDAWN_CLOUD_BASE_URL`); `local` uses an OpenAI-compatible Chat Completions endpoint (`EVERDAWN_LOCAL_BASE_URL`, `EVERDAWN_LOCAL_MODEL`); `groq` uses Groq (`GROQ_API_KEY`, default model `openai/gpt-oss-120b`).

Models: write `provider:model` anywhere a provider is accepted (`create`, `switch`, `health`, `--verify-provider`, `eval`, `routing.json`), for example `claude:claude-sonnet-5-5` or `groq:openai/gpt-oss-20b`. Without a model, `EVERDAWN_<PROVIDER>_MODEL` applies, then the provider's default.

Context budget: each prompt is fitted to a per-provider token budget (32k for `codex`, `claude` and `cloud`; 8k for `local`; 5k for `groq`, whose free tier allows 8k a minute); set `EVERDAWN_<PROVIDER>_CONTEXT_TOKENS` to change it. The latest tool result and the diff are kept, and older events are summarised to one line each.

Memory: notes persist across runs in two scopes, global (yours, for preferences) and per repository (keyed by its root commit, so every clone shares them). The agent can only save repository notes, through the `remember` tool (edit profiles and up, at most 500 characters, refused if it looks like a secret, 50 notes per scope). Notes reach the model fenced with the run's nonce: owner notes first, agent notes marked untrusted, and none of them can change policy.

Routing (optional): put rules in `.everdawn/routing.json`. Each phase maps to one provider, and each failure category maps to an ordered list of fallback providers; there is no scoring. The phase comes from the agent's plan: `plan` until one exists, `implement` while steps are open, `verify` when all are done. On a configured failure (`quota`, `busy`, `network`, `logged-out`, `configuration`, `invalid-response`, `provider`) the run switches through a checkpoint and retries the same step, and a provider that failed is not routed to again in that run. Every choice is logged as `routing.decision` with its rule.

```json
{ "phases": { "plan": "claude", "implement": "codex", "verify": "claude" },
  "fallback": { "quota": ["claude", "cloud"], "network": ["local"] } }
```

Reading: `read` takes `path`, or `paths` for up to 12 files in one step. Each file is still checked and logged on its own.

Self-correction: a failed or denied tool call is reported back to the agent. Two denials, or the same failure three times, stop the run; a broken sandbox or event log stops it at once.

Verification: with `--verify`, your command runs first, sandboxed and offline, on a clean copy of the finished work. If it passes, a reviewer with fresh context and read-only tools accepts the change or lists defects. Rejected work goes back for at most two repairs, then the run reports `verified: false` and exits with code 1. Ignored files such as `node_modules` are not in the copy, so the command must work without them. With `--no-review`, nobody notices if the agent weakened your tests.

Team: with `--team`, a planner first reads a copy of the repository and drafts the plan. One writer, the same agent as without `--team`, does the work. Then a reviewer (reads) and a tester (writes and runs its own checks) judge the result at the same time, each in its own disposable copy, and both must accept. They see the task and the files, not the plan or the writer's steps. A tester's verdict counts only after it has run a command, and a reviewer can accept only after reading a file. If the planner fails, the writer works without a plan; if a checker fails, the work is not accepted. All agents share the run's limits and can never do more than its profile allows; `status` lists what each one spent. `--verify` can be added to run your own tests first.

Parallel writers: with `--parallel`, the planner splits the work into parts and names the files of each. Parts without a common file or dependency are written at the same time, each by its own writer in its own copy, and merged with git in the order they finish. If two parts collide, the later one is done again on top of the merged work. Then one writer, the lead, checks that the pieces fit and finishes what is missing, and the usual checks follow. It costs more tokens than one writer.

Issues and pull requests: the text of an issue is untrusted and reaches the agents fenced as such. `--pr` needs the GitHub command line tool `gh`, logged in. A pull request is opened only for the exact version that passed its checks, never if it changes CI automation, and never merged by Everdawn. Its text shows the evidence from the event log. The test command is found for npm projects; name it with `--verify` for others.

Limits: the token limit is checked before each model call, so the call already in flight can overshoot it. The time limit also cuts off the call in flight, and every call times out after 600 seconds (`EVERDAWN_PROVIDER_TIMEOUT_SECONDS`). When a provider asks to try again within a minute, the agent waits; that costs no step. Real usage is recorded when the provider returns it, otherwise it is estimated and marked.

Evaluation: `everdawn eval` proves that each task in `evals/corpus.js` (`--set hard`: `evals/hard.js`; `--set large`: `evals/large/`, four small projects) fails as given and passes with its reference solution, without a model. `--live` measures an agent with hidden acceptance checks and **spends tokens**, so it needs a total cap. Modes: `baseline` (first error ends the run), `recover`, `verified` (add `--verify-provider` to review with another model), `team`.

Each report scores the stages separately: `answers` (hidden check, with a 95% interval), `completion` (including false claims of success), `selfCorrection` (attempts solved despite errors), `verification` (every review verdict checked against the truth: defects caught or missed, false alarms) and `performance` (tokens per solved task, steps, seconds). `--concurrency N` runs several attempts at once. A stopped evaluation continues with `eval --live --resume report.json --max-tokens N`, only on unchanged code. `eval compare a.json b.json` says whether a difference is reliable or could be luck.

## Security model

| Layer | Guarantee |
|---|---|
| Profiles (`read-only`, `edit`, `test`, `network-approved`) | Which tools a run may use at all |
| Approvals | Network and sensitive actions need a human `--approve…` on a single manual command; autonomous runs never get them |
| Sandbox | Commands run rootless with no network, no host files, no capabilities, CPU/memory/file/process/time limits and a RAM workspace capped at size + 512 MiB |
| Host git hardening | Workspace-controlled git config can never execute on the host |
| Event log | Append-only and hash-chained; every decision, call and result is recorded with a stop reason |

## Extensions

Extensions add skills, lifecycle hooks and MCP servers, and are **untrusted until proven otherwise**:

- **Pinned** by a SHA-256 digest over all files and the manifest; any change is rejected.
- **Scoped**: each declares the files, commands and network it needs and can only *narrow* what a run allows.
- **Fenced**: skill text reaches the model as marked untrusted input with its origin shown.
- **Sandboxed**: MCP servers and hooks run only inside the sandbox from verified, read-only copies; hooks can veto but never grant.

See `Everdawn-vault/Stages/06 - Extensibility.md` for the manifest format.

## Repository layout

```text
src/        CLI, agent loop, policy, tools, sandbox, extensions, MCP client, hooks
test/       node:test suites (unit, sandbox, end-to-end)
scripts/    doctor.sh
demo/       live demos, their example projects, and an offline fallback
Everdawn-vault/   design notes, stage records, threat/evidence matrix, diagrams (Obsidian vault)
```

## License

[MIT](LICENSE)

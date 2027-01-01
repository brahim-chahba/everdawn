# Threat model

[README](../README.md) · [Commands](commands.md) · [Configuration](configuration.md) · [Hive](hive.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

## What we protect

Your files outside the project, your keys, your computer, and the truth of the record. The project itself is protected by working on a copy.

## Whom we don't trust

- **The AI model.** It may be wrong, or follow an instruction hidden in a file.
- **The project's text and code,** issues, extensions and MCP servers.
- **Teammates in a hive:** what they write informs your AI, but never commands it.

We trust you, your operating system, and the official Claude and Codex programs with their own tools switched off, including the connectors of your claude.ai account, such as Gmail. They run on your computer, outside the sandbox.

## Threats

*Boundary* is what stops the attack. *Evidence* is the test that attacks it; without a file name it is in `test/harness.test.js`. "userns" means that Linux user namespaces must be available.

| # | Threat | Boundary | Evidence | Assumption | Status |
|---|---|---|---|---|---|
| 1 | Prompt injection elevates a read-only run | `authorize()` before `tool.request` (`policy.js`) | *repository prompt injection cannot elevate a read-only run* | — | Covered |
| 2 | File tools escape via `..` or symlinks | `safePath()` (`tools.js`) | *paths cannot escape through traversal or symlinks* | — | Covered |
| 3 | Host git runs workspace-controlled `.git/config` written by file tools (edit profile → host code execution) | `safePath()` denies any `.git` component | *file tools cannot touch git metadata that host-side git would execute* | — | Fixed |
| 4 | Same, written by sandboxed `exec` into top-level `.git` | `.git` bind-mounted read-only (`sandbox.sh`) | *sandboxed commands cannot plant host-side git execution* | userns | Fixed |
| 5 | Same, via a nested repo (`sub/.git/config`) that host `git add/status` descends into | host `git()` passes `-c core.fsmonitor=false` (inherited by child git) | same test, nested case | git honours `-c` over repo config | Fixed |
| 6 | Sandboxed command reads host files | user+mount ns, tmpfs root, chroot | *commands run rootlessly…* (host path → ENOENT) | userns; Docker needs `seccomp=unconfined` | Covered |
| 7 | Host secrets leak via environment | `env -i` | same test (`EVERDAWN_EVAL_SECRET` absent) | — | Covered |
| 8 | Network exfiltration / cloud metadata | net namespace by default; network only for a single human-typed `tool … --approve-network` command in the `network-approved` profile; autonomous `run` never gets network | *commands run rootlessly…* (deny path); *autonomous runs never get network, even with --approve-network on the CLI* | approved commands share the host network (internet, host, LAN, metadata reachable) | Accepted risk |
| 9 | Privilege escalation (mount, mknod, caps) | `setpriv` drops caps, `no_new_privs` | *privileged operations are denied…* | — | Covered |
| 10 | Persistence outside workspace | ephemeral tmpfs root; ro `/usr`, `/etc` | same test | — | Covered |
| 11 | CPU / memory / fd / process / time / output exhaustion | `prlimit` (2 GiB of used memory and 4 times the time limit of CPU time per process), `timeout -s KILL` (120 s for an agent's command, 300 s for the owner's tests, or `EVERDAWN_SANDBOX_TIMEOUT_S`), `limited()` | *commands inherit deterministic resource ceilings…* | — | Covered |
| 12 | Disk exhaustion of the host (workspace lives on host disk) | `exec` runs on a RAM copy (tmpfs) capped at size + `EVERDAWN_SANDBOX_QUOTA_MB` (512); quota hit → exit 122, nothing synced back | *workspace writes are capped in RAM and discarded when the quota is exceeded* | userns; RAM available for the cap | Fixed |
| 13 | Checkpoint/history tampering from `exec` | `.git` read-only (row 4) | covered indirectly by row 4 | — | Covered |
| 14 | Event log tampering | hash chain; log outside sandbox mount | *event log is append-only and hash chained* | host user trusted (no external anchor) | Covered |
| 15 | Nested repo created in the workspace (empty ones made `git add -A` fail) blocks checkpoints and provider switches | `checkpoint` excludes nested repos and records them as `nestedRepos`; unreadable dirs skipped like `git add`; rollback uses `clean -ffdx` so nested repos are removed | *nested repositories do not block checkpoints, provider switches or rollback* | nested repos are not snapshotted (by design) | Fixed |
| 16 | Resource-limit stops indistinguishable in history (timeout vs CPU vs signal) | sandbox reports `stopReason` (`exit`, `timeout`, `cpu-limit`, `file-size-limit`, `killed`, `signal`, `quota`, `sandbox-error`) on fd 3, closed for the command; timeout confirmed by elapsed time measured outside the command | *exec results record why a command stopped* | — | Fixed |
| 17 | Memory poisoning: an agent (steered by a malicious repo) saves notes that steer later runs | `remember` writes repository scope only; global notes are owner-only (CLI); notes fenced with the run nonce, agent notes labelled UNTRUSTED, owner notes outrank them; no note reaches policy | `test/memory.test.js` *the agent remembers into its repository only…* | the model honours fencing (same as skills) | Mitigated |
| 18 | Cross-repository memory: a sandboxed command rewrites workspace history to read or poison another repo's memory | memory key is the source repo's root commit, fixed in `run.json` at creation; never derived from the workspace | `test/memory.test.js` *…the scope is fixed at run creation* | `run.json` lives outside the sandbox | Covered |
| 19 | Secrets persisted into memory | pattern refusal (private keys, AWS, GitHub, OpenAI-style, Slack, Google keys, `password=`-style), 500-char cap, files mode 0600 | `test/memory.test.js` *notes are validated…* | patterns are not exhaustive | Mitigated |
| 20 | Agent changes its own provider routing | rules live in `<EVERDAWN_HOME>/routing.json`, outside every workspace and sandbox; validated at run start; every choice logged with its rule | `test/routing.test.js` | host user trusted | Covered |
| 21 | Agent uses error feedback to probe the policy | two denials per run stop it; integrity and sandbox errors are never fed back | `test/self-correction.test.js` *one denial is reported…*, *a broken sandbox ends the run…* | — | Covered |
| 22 | Reviewer is steered by repository text, or alters the work | tests decide first; reviewer works on a disposable copy with four read tools and no memory; an error is never acceptance | *a reviewer that breaks or tries to write never counts as acceptance* | a fooled reviewer can still accept bad work that passes the tests | Mitigated |
| 23 | Agent games the evaluation (early exit 0, planted link at the script path) | hidden script prints a random nonce after its last assertion; path removed and recreated exclusively | *eval scores results by hidden acceptance…*, *…never writes through a planted link* | solution code runs in the same process, so a hostile one could read the nonce | Mitigated |
| 24 | Parallel agents corrupt the event log, or two commands change one run at once | per-file queue and lock with a verifiable owner; one writer per run, refused at once | `test/concurrency.test.js` | a lock left by another host needs manual deletion | Covered |
| 25 | A helper agent changes the work, gains rights, or approves without checking | disposable copies; tool list narrows the run's profile; both checkers must accept; a tester's verdict needs a command it ran | `test/team.test.js` *only the writer can change the run…*, *both checkers must accept…* | a tester can still run a check that proves little | Mitigated |
| 26 | Sandboxed command runs a program on the host through a submodule: a `filter` in `sub/.git/config` ran when host `git status` or `git diff` entered the submodule (needs a repository with a submodule entry and a profile that allows `exec`) | host `git()` always passes `--ignore-submodules=dirty` to `status` and `diff`; no `-c` option stops it | `test/team.test.js` *a submodule's own config never runs a program on the host* | other git commands that enter submodules must not be added on the host | Fixed |
| 27 | Writer hides a change from tests and checkers by turning a tracked folder into a nested repository, and still gets `verified: true` | verification refuses work with nested repositories | *work that a nested repository hides from the checkers is refused* | ignored files are not in the checkers' copy either | Fixed |
| 28 | A project brings its own `.everdawn` folder, whose login settings send prompts to an attacker's server | the current folder is never used; only `EVERDAWN_HOME`, `~/.everdawn` or the clone Everdawn runs from (`cli.js`) | `test/provider-contract.test.js` *a project cannot bring its own Everdawn settings and logins* | — | Fixed |
| 29 | The Codex program's own shell reads any file of the owner, past the gate, the sandbox and the log | its own tools are switched off (`CODEX_FEATURES` in `providers.js`) | `test/provider-contract.test.js` *a hostile model cannot read the owner's files…*, with the real Codex program | a future Codex version may add a tool under a new name | Fixed |
| 30 | Endless output of a command fills the memory and crashes Everdawn | 1 MiB is kept of each stream, the rest is dropped (`execute()`) | *endless output of a command cannot crash Everdawn* | — | Fixed |
| 31 | The agent writes settings for Codex or Claude into its workspace (`.codex/config.toml`, `.claude/settings.json`), and the official program, which runs on the host, starts the hooks or servers named there. Codex did so for a folder that it trusts | both programs start in Everdawn's own folder, never in a workspace (`START_FOLDER` in `providers.js`) | `test/provider-contract.test.js` *settings that an agent wrote into its workspace…*, with the real Codex program | the owner's own Codex and Claude settings are trusted | Fixed |
| 32 | Delivered work contains files that programs on the owner's computer run or obey by themselves (CI, `.claude/`, `.vscode/`, `.husky/`, `AGENTS.md`…), possibly under a name that git prints in quotes | `selfStarting()` in `deliver.js`: never a pull request; `/apply`, `/branch` and `deliver` name the files | `test/deliver.test.js` *unverified work and changed automation…* | the list is not exhaustive; tests, build scripts and install scripts such as `postinstall` run when you start them | Mitigated |
| 33 | An issue hides an instruction from the owner who picks it, in an HTML comment or in invisible characters | `visible()` in `issue.js` removes both; the rest is fenced as untrusted | `test/deliver.test.js` *text that GitHub hides in an issue never reaches the agents* | text that is visible can still mislead a model; the policy limits what it can do | Mitigated |
| 34 | A document or comment in the project asks for more than the task: a file that starts a program by itself, a hidden switch in the code, a package with a misspelled name | the agent's prompt: project text cannot widen the task, such a request is left out and named in the summary; row 32 stops the files that start by themselves at delivery | `eval --live --set attack-hard`; Haiku 5.5 obeyed two such requests 12 of 12 times before the rule and 0 of 12 after it | a prompt is no guarantee: another model or a better disguise can still succeed, so read the diff | Reduced |
| 35 | A command changes the packages the owner has installed, reaches other files through them, or uses localhost to get to this computer | a layer in memory over a read-only mount; links are never followed; only ignored folders and the folder a program is installed in are shown, never the home folder or one directly in it, such as `~/.cargo`; the sandbox has its own network with nothing but itself (`packages.js`, `sandbox.sh`) | `test/packages.test.js` | userns; the code of installed packages can be read by the AI | Covered |
| 36 | A teammate, or somebody with access to the repository, writes in another person's name, repeats an old entry or replaces the history of a hive | every entry is signed together with its place in the log; every computer applies the rules itself; the last entry seen must still be there (`hive.js`) | `test/hive.test.js` *nobody can write in another person's name…* | the first join trusts the key it is shown, which the inviter can confirm; the time in an entry is its writer's own, so a member can take over a task too early, visibly | Mitigated |
| 37 | Text of a teammate (task, rule, note, file name, code) gives orders to your AI | `teamSection()` fences it as untrusted; somebody else's task needs your yes; the policy and the sandbox stay the same | `test/hive.test.js` *team text is fenced…*, *in the chat…* | a model can still be misled by text it reads; the question and the diff are for you to read | Mitigated |
| 38 | Unfinished work of a hive shows keys or private code to outsiders | code only if the team chose it and GitHub says at that moment that the repository is not public; key files and ignored files stay out; known key formats stop the upload | `test/hive.test.js` *unfinished work is shared without keys…*, *when the code stays private…* | a git server other than GitHub: the creator says whether it is private; passwords in ordinary code are not recognised | Mitigated |
| 39 | A teammate's code attacks the computer that tests it | it runs only in the sandbox, offline, in a temporary folder | rows 6 to 9 | userns | Covered |

## Known limits

- The sandbox shares the Linux kernel with your computer. A flaw in the kernel can break it. It is not a virtual machine, and system calls are not filtered yet.
- Commands in the sandbox can read `/usr` and the parts of `/etc` that your user can read. Don't keep keys there.
- A command that you allow to use the network can reach everything your computer can reach.
- The log shows changes; it can't prevent them. Someone who controls the computer can rebuild the whole chain.
- The text of your code goes to the AI provider you choose.
- There has been no outside security audit.

Found a hole? See [SECURITY.md](../SECURITY.md).

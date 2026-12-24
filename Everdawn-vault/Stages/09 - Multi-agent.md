---
tags:
  - everdawn
  - stage
  - stage-9
stage: 9
state: built; reviewer repairs shown, team benefit not shown
updated: 2026-12-24
---

# Stage 09 — Multi-agent

Goal: planner, one writer, reviewers and testers working on one run. Kept only if it beats the single agent of [[08 - Self-correction]] at an acceptable cost.

## Accomplished

- **Safe event log** (`src/lock.js`, `src/event-log.js`): appends from several processes, or from several agents in one process, keep one valid hash chain. Before this, two parallel writers broke the log at its second entry.
- **Agent names:** an event can carry the agent that wrote it, covered by the hash. The reviewer's log uses it.
- **One writer per run:** a second CLI command that could change a run is refused at once. `status`, `history` and read-only tools still work.

- **Pipeline** (`run --team`, `src/roles.js`, `src/verify.js`): planner → one writer → reviewer and tester in parallel → repair, at most twice.

| Agent | Works on | May use | Ends with |
|---|---|---|---|
| Planner | disposable copy | read tools | a plan; it cannot mark steps as done |
| Writer | the run's workspace | the run's profile | finished work |
| Reviewer | disposable copy | read tools | accept (only after reading a file) or reject, quoting the broken rule |
| Tester | disposable copy | read, write, exec | accept or reject, only after running something |

## Can the reviewer find real bugs?

`everdawn eval review`, SubQ, 48 changes with one known bug and 24 correct ones. A catch counts only if the review names the bug.

| Reviewer | Bugs caught | Correct changes rejected | Tokens |
|---|---|---|---|
| Stage 8 instructions | 32/48 (67%) | 14/24 (58%) | 1.27M |
| Must quote the broken rule | 44/48 (92%) | 2/24 (8%) | 1.72M |

- Both remaining rejections of correct changes pointed at real gaps in the reference material, since fixed.
- Not a clean before and after: the instructions were tuned on these same 24 cases, and flaws in the reference solutions were fixed in between. New cases are needed to confirm it.
- Groq's free tier (200k tokens a day per model) is too small for this test. `gpt-oss-20b` could not follow the output format.
- Decision: the reviewer is worth keeping as a role.

## Does the team beat one agent?

Not shown. **A single agent stays the default; `--team` is optional.**

Larger set (`--set large`: 4 small projects with written rules and hidden checks), SubQ, 24 Dec 2026, code `6114ed432ea0`. Scores are after two unfair hidden checks were corrected; the finished work was checked again, not run again.

| Setup | All scored attempts | Shop and table tasks only | Tokens per attempt there | List price there |
|---|---|---|---|---|
| One agent | 5/7 | 4/4 | 695k | $0.18 |
| Agent + reviewer | 3/3 | 3/3 | 647k | $0.17 |
| Team | 4/4 | 4/4 | 915k | $0.24 |

- Do not compare the first column: only the single agent was scored on the template and calendar tasks. The others lost those attempts to calls over 10 minutes or to the spending cap.
- On the two shared tasks every setup solved everything, so the team only cost more (about 32% more tokens).
- The checkers accepted all 7 results they judged, and all 7 were correct. They had nothing to catch, so no repair took place.
- The single agent failed the template task twice with the same bug (`constructor` accepted as a filter, though docs/errors.md calls an unknown filter a mistake) and claimed success both times. The next section tests whether a checker catches it.
- Codex as reviewer on the planted bugs of this set: 10 of 15 judged before the token cap, 7 of 7 bugs caught. It also rejected all 3 reference solutions, mostly for real gaps, since fixed.

## Can a checker catch what the single agent missed?

Yes, the reviewer can. Claude Haiku 5.5 judged both failed template solutions, twice in each role (1.9M tokens with the control).

| Haiku as | Failed solutions rejected for a real bug | Named the `constructor` bug | Correct solution rejected |
|---|---|---|---|
| Reviewer | 4/4 | 3/4 | 1/2 |
| Tester | 1/4 | 1/4 | 0/2 |

- The fourth reviewer verdict named another real bug: `loop.parent` returned a data field called `loop`.
- Haiku also found a real bug in our reference solution (a mistake in `elsif` was reported at the `if`). It is fixed, and both rules are now checked. The control in the table is the fixed version.
- The one rejection of the correct solution is arguable: "src/mail.js must keep working unchanged" conflicts with the new escaping when a name contains `&`. The task text should be clearer.
- The tester costs the most time and missed most. The reviewer looks like the more useful checker.

### From start to finish

Template task, Claude Haiku 5.5 as writer and reviewer, 3 attempts per setup, 24 Dec 2026, commit `3127102`, 3.9M tokens:

| Setup | Solved | Average tokens |
|---|---|---|
| One agent | 3/3 | 492k |
| Agent + reviewer | 3/3 | 802k |

- In all three reviewed attempts the first "finished" was wrong. The reviewer rejected all 4 wrong versions and accepted only the 3 correct ones; the writer repaired its work each time, once in two rounds.
- One agent alone solved the task just as often for fewer tokens, so this does not show a higher solve rate. It shows that wrong "finished" claims are caught and repaired.
- One task and three attempts per setup: an indication, not a proof.
- Recommendation: use `--verify` for work that matters.

## Design

- A lock file appears together with its owner (process id, start time, host). A crashed owner's lock is taken over. A lock from another host is never judged; the error says which file to delete.
- The pipeline is fixed, not a task graph. A graph waits until an evaluation shows the need.
- Both checkers must accept. A rejection by either goes back to the writer; a checker that fails is never counted as acceptance.
- A failed planner does not stop the run, because a plan only helps the writer.
- Helpers see the task and the files, never the plan or the writer's steps, so they do not inherit its mistakes.
- Defects reach the writer marked as untrusted, with the agent that reported them.
- No dependency and no `flock`: Node has no binding for it.

## Bugs

- Fixed: calls from one process could enter the log out of order, because the folder check ran before the queue. Found by repeating the test; afterwards 40 of 40 repeats passed.

- Fixed: in the first live run a reviewer accepted without opening a file. Such an approval is now refused, like a tester's verdict without a command.

- Fixed, found by the larger tasks: files were read one per step (now up to 12); "try again in 5 s" ended a run (the agent now waits); a lost connection gets 6 tries; interrupted evaluations lost their results (now saved after every attempt).
- Fixed: about 1 in 20 SubQ replies was malformed. The strict schema made it worse, because SubQ could then no longer send a write or patch. Plain JSON mode works.

- Fixed after two independent agent reviews of this branch: a sandbox escape through submodules and work hidden in nested repositories (rows 27 and 28 of [[05 - Threat Evidence Matrix]], both older than this stage); a checker that changed provider no longer saw new files; team evaluations skipped some real failures; lost connections used up steps and retries. Each has a test that fails on the old code.
- Codex ignores `AGENTS.md`, which is repository text: `codex debug prompt-input` shows it in the prompt without our setting and not with it. Checked without a model call; the account is at its limit until 27 Dec 2026.

## Limits

- A SubQ call can run past 10 minutes without an answer; three attempts were lost that way.

- The writer lock covers CLI commands. Inside the pipeline, helpers cannot reach the workspace because their tools are bound to their own copy.
- Ignored files such as `node_modules` are not in the copies, so the tester cannot use them.
- The tester may overwrite existing files in its own copy; only the instructions forbid it.
- If a container is recreated while it holds a lock, its host name changes and the lock must be deleted by hand.

## Evidence

- `test/concurrency.test.js`: 4 other processes and 2 agents in one process, 150 events; a killed owner with 6 processes competing for its lock.

- `test/team.test.js`: the whole pipeline with a repair, proof that the checkers run at the same time, helpers refused when they write or skip testing, failures of each role, one shared budget.

- First live runs (SubQ, 24 Dec 2026): `hard-split-invoice` and `hard-csv` solved and accepted by both checkers, at 269k and 210k tokens. Partly estimated, because connections dropped while the computer slept. The single agent averaged about 60k per solved hard task.

## Next

- Complete the template and calendar tasks for all setups, at least 3 rounds.
- Test the reviewer and tester on SubQ with the planted bugs of the larger set.

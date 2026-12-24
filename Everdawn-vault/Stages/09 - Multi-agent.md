---
tags:
  - everdawn
  - stage
  - stage-9
stage: 9
state: in progress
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

## Limits

- The writer lock covers CLI commands. Inside the pipeline, helpers cannot reach the workspace because their tools are bound to their own copy.
- Ignored files such as `node_modules` are not in the copies, so the tester cannot use them.
- The tester may overwrite existing files in its own copy; only the instructions forbid it.
- If a container is recreated while it holds a lock, its host name changes and the lock must be deleted by hand.

## Evidence

- `test/concurrency.test.js`: 4 other processes and 2 agents in one process, 150 events; a killed owner with 6 processes competing for its lock.

- `test/team.test.js`: the whole pipeline with a repair, proof that the checkers run at the same time, helpers refused when they write or skip testing, failures of each role, one shared budget.

- First live runs (SubQ, 24 Dec 2026): `hard-split-invoice` and `hard-csv` solved and accepted by both checkers, at 269k and 210k tokens. Partly estimated, because connections dropped while the computer slept. The single agent averaged about 60k per solved hard task.

## Next

- Harder work for the evaluation: a single SubQ agent solves the hard set (23 of 23), so it leaves nothing to improve.

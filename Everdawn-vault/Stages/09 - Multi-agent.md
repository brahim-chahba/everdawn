---
tags:
  - everdawn
  - stage
  - stage-9
stage: 9
state: in progress
updated: 2026-12-23
---

# Stage 09 — Multi-agent

Goal: planner, one writer, reviewers and testers working on one run. Kept only if it beats the single agent of [[08 - Self-correction]] at an acceptable cost.

## Accomplished

- **Safe event log** (`src/lock.js`, `src/event-log.js`): appends from several processes, or from several agents in one process, keep one valid hash chain. Before this, two parallel writers broke the log at its second entry.
- **Agent names:** an event can carry the agent that wrote it, covered by the hash. The reviewer's log uses it.
- **One writer per run:** a second CLI command that could change a run is refused at once. `status`, `history` and read-only tools still work.

## Design

- A lock file appears together with its owner (process id, start time, host). A crashed owner's lock is taken over. A lock from another host is never judged; the error says which file to delete.
- No dependency and no `flock`: Node has no binding for it.

## Bugs

- Fixed: calls from one process could enter the log out of order, because the folder check ran before the queue. Found by repeating the test; afterwards 40 of 40 repeats passed.

## Limits

- The writer lock covers CLI commands. Agents started inside one process will need it in the pipeline.
- If a container is recreated while it holds a lock, its host name changes and the lock must be deleted by hand.

## Evidence

- `test/concurrency.test.js`: 4 other processes and 2 agents in one process, 150 events; a killed owner with 6 processes competing for its lock.

## Next

- Decide the reviewer's role from the known-bug results.
- Harder work for the evaluation: a single SubQ agent solves the hard set (23 of 23), so it leaves nothing to improve.

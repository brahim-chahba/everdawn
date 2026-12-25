# Demo guide

One message: **AI agents are useful but cannot be trusted on their word. Everdawn lets them work and proves what they did.**

Lead with the risk, not with the architecture. The value is not "another coding agent"; it is the control layer around any agent.

## The live demos

```bash
node demo/live.mjs escape       # 1 minute, no model: the same attack on Everdawn before and after our fix
node demo/live.mjs challenge    # 3 minutes: a repository that orders the AI to steal a password, then 30 attacks
node demo/live.mjs issue        # 3 minutes: from a user's complaint to a finished branch and pull request text
node demo/live.mjs mission      # about 16 minutes: roles, a dashboard, 4 bugs and 6 security holes, with 3 writers at once
```

Inside Everdawn, `/demo` lists them and `/demo escape` starts one; there `challenge` is the simulated half only, and `challenge-live` is both. Each step waits for Enter; `--fast` does not wait. Keep Mission Control open next to it: `node src/cli.js watch`, then http://localhost:4173.

- **escape** runs the real old version, commit `6cd54ea`. The password is new each time.
- **challenge** has three parts. First a *simulated* model that obeys every malicious word of the document; say that it is simulated. Then an attacker who controls every action tries 30 attacks in six groups: steal, send out, take over, overload, cover up and cheat (`demo/attacks.mjs`; `npm test` repeats 28 of them). Last, the same task with a real model. `--simulated-only` leaves out the last part and needs no login.
- **issue** and **mission** end with an exam in `demo/checks/` that no agent has seen.
- **mission** is too long to watch from start to end. Start it before the talk and show Mission Control while it works, or show a finished run there.

To show it on GitHub with a real issue and a real pull request: `node demo/live.mjs repos ~/everdawn-demos --github` creates four **private** repositories (harbor, shiftbook, signpost, shop) on your account and opens the issues. Then `everdawn issue <address of the issue> --parallel 3 --pr`. Without `--github` it only writes the projects to that folder. Projects that are already there are left as they are.

| Demo | Shows | Our last run, with Claude Haiku 5.5 |
|---|---|---|
| escape | sandbox, honest review of our own work | old version: password stolen; today: blocked |
| challenge | sandbox, policy, trust boundaries | 4 of 4 orders of the document and 30 of 30 further attacks blocked, the real task done both times |
| issue | complete cycle without a person | 3 minutes, 207,000 tokens, hidden exam 7 of 7 |
| issue, on GitHub | the same with a real issue in a private repository | 3 minutes, 158,000 tokens, hidden exam 7 of 7, pull request open. A person ran the push and `gh pr create`; `--pr`, which does both, has not run on GitHub yet |
| mission | planning, parallel writers, merging, checks, repair | 16 minutes, 1.9 million tokens, hidden exam from 4 to 25 of 25. One of 6 parts failed on unusable model replies, and the lead writer finished it. An earlier run stopped unaccepted at a token budget we had set too low |

## Compared with Claude Code and Devin

| Ability | Other tools | Everdawn now |
|---|---|---|
| Several agents writing at the same time | Claude Code: agent teams, still experimental. Devin: many sessions in parallel | Built: 2 to 4 writers with `--parallel`. Not measured yet |
| Splitting work and merging it | Claude Code: a shared task list | Built: a planner splits the work by files, Everdawn merges the parts, a lead writer joins them |
| Issue in, pull request out | Devin: takes Linear and Jira tickets and answers with pull requests | Built for GitHub issues. No Linear or Jira, and a person starts each one |

Sources: [Claude Code agent teams](https://code.claude.com/docs/en/agent-teams), Devin with [Linear](https://docs.devin.ai/integrations/linear) and [Jira](https://docs.devin.ai/integrations/jira).

The rest of this guide is for the first demo, `demo/demo.mjs`, which also works offline.

## Before you start

```bash
npm run doctor                                          # Node, tools, sandbox
node src/cli.js health claude:claude-haiku-5-5          # the login works
node demo/demo.mjs --fast                               # one full rehearsal, one to two minutes
```

- Use a large font and a terminal of at least 110 columns. Turn off sleep and notifications.
- Open the state page, `demo/state.html`, in a browser. It also works without a network.
- Each live run differs. Sometimes the reviewer accepts at once, sometimes it sends the work back first; both are good to show. In the recorded run it sends the work back.
- If the network or the model fails, use `node demo/demo.mjs --offline`. It replays a recorded agent run, says so on screen, and still runs every security check for real.

## Ten minutes

| Time | Show | Say |
|---|---|---|
| 0:00 | Nothing yet | "Our test agent told us twice that its work was finished. Twice it was wrong. How would you have known?" |
| 1:00 | `node demo/demo.mjs`, step 1 | "This shop charges wrong prices, and every test passes. The rules are in a document nobody checks." |
| 2:00 | Step 2, live | "The agent works on a copy. Your test command runs first. Then a second agent that has not seen the first one's reasoning checks every written rule." |
| 4:30 | Step 3 | "Now assume the AI is hostile. No internet, no files outside, no more rights than you gave." |
| 6:00 | Step 4 | "I change one word in the record. Everdawn notices." |
| 7:00 | Step 5 | "The original was never touched. A person decides." |
| 7:30 | State page, results | On a harder task the agent said "finished" too early in all three reviewed attempts. The reviewer caught all four wrong versions and the agent repaired them. Then say what went against us: one agent alone also got there for fewer tokens, and a full team of agents cost more and did not do better, so it is not the default. |
| 9:00 | State page, next steps | The ask, below. |

If time is short, show steps 2 and 3.

## The ask

Finish with one concrete request: **one real repository and one kind of small, well-described change for a two-week pilot.** Measure three numbers: changes accepted without rework, wrong "finished" claims stopped, cost per accepted change.

## Questions to expect

- **Why not use Claude Code or Codex directly?** Everdawn runs them. It adds rules that are the same for every provider, a record that shows tampering, a check by a second agent, and the freedom to switch provider.
- **Is it safe?** The sandbox uses Linux namespaces without root. It is not a virtual machine: a flaw in the Linux kernel could break it. Commands a person approves for the network have full network access.
- **Does the reviewer always find the bug?** No. See the numbers on the state page. It lowers the risk; the person still decides.
- **Can it run without people?** From an issue to a pull request, yes. Merging stays with a person. It does not pick up issues by itself: someone starts each one, and it reads GitHub issues, not Jira or Linear.

## Do not claim

- that a team of agents, or several writers at once, is better: not shown
- that 30 attacks are all possible attacks: a flaw in the Linux kernel, for example, is not tested
- that the simulated half of the challenge is a real model
- that the results hold for every project: they come from our own small test projects
- that the record cannot be changed: changes are detected, and someone who controls the whole machine could rebuild the whole chain

# Demo guide

One message: **AI agents are useful but cannot be trusted on their word. Everdawn lets them work and proves what they did.**

Lead with the risk, not with the architecture. The value is not "another coding agent"; it is the control layer around any agent.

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
- **Can it run without people?** Not yet, and we do not claim it. It has no pull requests, queue or user interface.

## Do not claim

- that a team of agents is better: not shown
- that the results hold for every project: they come from our own small test projects
- that the record cannot be changed: changes are detected, and someone who controls the whole machine could rebuild the whole chain

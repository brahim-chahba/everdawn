# Demos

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
- **mission** is long. Follow it in Mission Control.

To show it on GitHub with a real issue and a real pull request: `node demo/live.mjs repos ~/everdawn-demos --github` creates four **private** repositories (harbor, shiftbook, signpost, shop) on your account and opens the issues. Then `everdawn issue <address of the issue> --parallel 3 --pr`. Without `--github` it only writes the projects to that folder. Projects that are already there are left as they are.

| Demo | Shows | Our last run, with Claude Haiku 5.5 |
|---|---|---|
| escape | the sandbox, and a hole we had ourselves | old version: password stolen; today: blocked |
| challenge | sandbox, policy, trust boundaries | 4 of 4 orders of the document and 30 of 30 further attacks blocked, the real task done both times |
| issue | complete cycle without a person | 3 minutes, 207,000 tokens, hidden exam 7 of 7 |
| issue, on GitHub | the same with a real issue in a private repository | 3 minutes, 158,000 tokens, hidden exam 7 of 7, pull request open. A person ran the push and `gh pr create`; `--pr`, which does both, has not run on GitHub yet |
| mission | planning, parallel writers, merging, checks, repair | 16 minutes, 1.9 million tokens, hidden exam from 4 to 25 of 25. One of 6 parts failed on unusable model replies, and the lead writer finished it. An earlier run stopped unaccepted at a token budget we had set too low |

## The first demo

`demo/demo.mjs` lets an agent repair a shop whose prices are wrong while all its tests pass, then attacks the sandbox and changes one word of the log.

```bash
node demo/demo.mjs              # live, needs a login
node demo/demo.mjs --offline    # replays a recorded agent run; the security checks still run for real
```

## Read the results with care

- We wrote the projects and the attacks. They are small, and 30 attacks are not all possible attacks.
- issue and mission succeeded once each. Every live run is different.
- The simulated half of the challenge is not a real AI, and says so on the screen.

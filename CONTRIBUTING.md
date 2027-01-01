# Contributing

## Set up

```bash
git clone https://github.com/brahim-chahba/everdawn && cd everdawn
npm ci
npm run doctor                       # can this computer run the sandbox?
npm run check && npm test            # uses no AI and no tokens
EVERDAWN_SKIP_SANDBOX=1 npm test     # only if user namespaces are not available
npm link                             # makes `everdawn` start this clone
```

A clone keeps its `.env`, logins and runs in its own folder, an installed Everdawn in `~/.everdawn`.

## Where things are

| Path | Holds |
|---|---|
| `src/cli.js`, `src/shell.js`, `src/watch.js` | commands, terminal, Mission Control |
| `src/agent.js`, `src/context.js` | the agent loop and what the AI gets to see |
| `src/providers.js` | the connection to each AI |
| `src/policy.js`, `src/tools.js`, `src/sandbox.sh` | the gate, the tools and the sandbox |
| `src/event-log.js` | the chained log |
| `src/verify.js`, `src/roles.js`, `src/parallel.js` | checks, helper agents, parallel writers |
| `src/hive.js`, `src/hive-chat.js` | several people on one project: the shared log and its commands |
| `src/issue.js`, `src/deliver.js` | from an issue to a branch or pull request |
| `evals/` | tasks with hidden checks, to measure agents |
| `demo/` | the live demos; `npm test` uses parts of them |

## Rules

- **The AI is not trusted.** No rule may depend on it following an instruction.
- **A change to the gate, the sandbox, the log or a provider needs a test that attacks it.** Add the threat to the [threat model](docs/threat-model.md).
- **A claim about quality needs a measurement.** See [evaluation](docs/evaluation.md).
- Keep changes small. A new dependency needs a reason in the pull request.
- Never commit keys, logins or anything from `.everdawn/`.

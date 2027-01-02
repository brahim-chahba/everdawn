# Configuration

[README](../README.md) · [Commands](commands.md) · [Packages and permissions](packages.md) · [Configuration](configuration.md) · [Hive](hive.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

Put settings in your environment, or in the file `~/.everdawn/.env`; [`.env.example`](../.env.example) shows the names. In a clone the file is `.env` in the clone itself. Git ignores it; never commit keys.

## Log in

Everdawn keeps its logins apart from your normal Claude and Codex settings. Inside the terminal, use `/login`. On the command line:

```bash
everdawn login claude
everdawn login codex
everdawn health claude:claude-haiku-5-5      # does the login work?
```

The logins are in the folder `auth`, next to the [other data](commands.md#where-your-work-is). Groq, `cloud` and `local` have no login; they use the settings below.

## Providers

| Provider | Uses | Settings |
|---|---|---|
| `claude` | Claude Agent SDK | login above |
| `codex` | Codex SDK | login above |
| `groq` | Groq | `GROQ_API_KEY`; default model `openai/gpt-oss-120b` |
| `cloud` | any OpenAI-compatible Responses API | `EVERDAWN_CLOUD_API_KEY` or `OPENAI_API_KEY`, `EVERDAWN_CLOUD_MODEL`, optional `EVERDAWN_CLOUD_BASE_URL` |
| `local` | any OpenAI-compatible Chat Completions endpoint | `EVERDAWN_LOCAL_BASE_URL`, `EVERDAWN_LOCAL_MODEL` |

Write `provider:model` anywhere a provider is accepted (`create`, `switch`, `health`, `--verify-provider`, `eval`, `routing.json`), for example `claude:claude-sonnet-5-5` or `groq:openai/gpt-oss-20b`. Without a model, `EVERDAWN_<PROVIDER>_MODEL` applies, then the provider's default.

## Context budget

Each prompt is fitted to a per-provider token budget (32k for `codex`, `claude` and `cloud`; 8k for `local`; 5k for `groq`, whose free tier allows 8k a minute); set `EVERDAWN_<PROVIDER>_CONTEXT_TOKENS` to change it. The latest tool result and the diff are kept, and older events are summarised to one line each. Claude keeps the conversation while a run works, so after the first call it gets only what is new; after a provider switch, a failed call or a full budget, it gets the fitted prompt again.

## Limits

The token limit is checked before each model call, so the call already in flight can overshoot it. The time limit also cuts off the call in flight, and every call times out after 600 seconds (`EVERDAWN_PROVIDER_TIMEOUT_SECONDS`). When a provider asks to try again within a minute, the agent waits; that costs no step. Real usage is recorded when the provider returns it, otherwise it is estimated and marked.

## Memory

Notes persist across runs in two scopes, global (yours, for preferences) and per repository (keyed by its root commit, so every clone shares them). The agent can only save repository notes, through the `remember` tool (edit profiles and up, at most 500 characters, refused if it looks like a secret, 50 notes per scope). Notes reach the model fenced with the run's nonce: owner notes first, agent notes marked untrusted, and none of them can change policy.

## Routing

Optional. Put rules in `.everdawn/routing.json`. Each phase maps to one provider, and each failure category maps to an ordered list of fallback providers; there is no scoring. The phase comes from the agent's plan: `plan` until one exists, `implement` while steps are open, `verify` when all are done. On a configured failure (`quota`, `busy`, `network`, `logged-out`, `configuration`, `invalid-response`, `provider`) the run switches through a checkpoint and retries the same step, and a provider that failed is not routed to again in that run. Every choice is logged as `routing.decision` with its rule.

```json
{ "phases": { "plan": "claude", "implement": "codex", "verify": "claude" },
  "fallback": { "quota": ["claude", "cloud"], "network": ["local"] } }
```

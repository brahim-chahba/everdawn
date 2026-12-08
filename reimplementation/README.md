# Everdawn: concise reimplementation guide

This is the only artifact kept in `reimplementation/`. It explains how to rebuild the first vertical slice; it does **not** duplicate the project. Use the working implementation in `../src/` when you need exact details.

## Result to reproduce

A Node.js 20+ CLI that clones a Git repository into a disposable run directory, gates every tool call through one of four permission profiles, runs commands in a rootless/network-denied Linux sandbox, records a hash-chained JSONL log, and switches among Codex, Claude, a direct cloud API, and a local OpenAI-compatible endpoint using only observable state.

## 1. Scaffold

```sh
mkdir -p everdawn/{src,test}
cd everdawn
npm init -y
npm install @openai/codex-sdk @anthropic-ai/claude-agent-sdk openai
```

Set `"type": "module"`, require Node 20+, and add:

```json
{
  "bin": { "everdawn": "src/cli.js" },
  "scripts": {
    "test": "node --test",
    "check": "node --check src/cli.js"
  }
}
```

Create these files in order:

```text
src/event-log.js   src/policy.js      src/workspace.js
src/sandbox.sh     src/tools.js       src/providers.js
src/agent.js       src/cli.js         test/harness.test.js
```

## 2. Canonical event log

Write one JSON object per line. Every event contains `seq`, `time`, `type`, `data`, `prevHash`, and `hash`. Canonicalize object keys before hashing; verify the complete chain before every append; open with append mode and `fsync` before returning.

```js
const unsigned = {
  seq: events.length + 1,
  time: new Date().toISOString(),
  type,
  data,
  prevHash: events.at(-1)?.hash ?? "0".repeat(64),
};
const event = { ...unsigned, hash: sha256(JSON.stringify(stable(unsigned))) };
await handle.write(`${JSON.stringify(event)}\n`);
await handle.sync();
```

Reject a log when a sequence, previous hash, or recomputed hash differs. This makes tampering detectable; add file locking before supporting concurrent writers.

## 3. Four policy profiles

Keep authorization data-driven and call it before every tool:

```js
const read = ["list", "search", "read", "diff", "history", "checkpoint"];
const edit = [...read, "patch", "write", "move", "remove"];
export const PROFILES = {
  "read-only": new Set(read),
  edit: new Set(edit),
  test: new Set([...edit, "exec", "test"]),
  "network-approved": new Set([...edit, "exec", "test"]),
};
```

For `args.network === true`, require **both** the `network-approved` profile and approval attached to that single manual tool invocation. Do not let an autonomous multi-step run inherit blanket network approval.

Log `policy.decision`, then either reject or log `tool.request`, execute, and log `tool.result`/`tool.error`.

## 4. Disposable Git runs and checkpoints

Store each run under:

```text
$EVERDAWN_HOME/runs/<timestamp-random>/
  run.json
  events.jsonl
  workspace/        # git clone --no-local
```

At creation, save the source root and base `HEAD`, clone into `workspace/`, emit `run.created`, and create a baseline checkpoint.

Create a checkpoint without moving `HEAD`:

```sh
git add -A
git write-tree
git commit-tree TREE -p HEAD -m "Everdawn checkpoint: REASON"
```

Preserve and restore the caller's original index tree around those commands. Before switching providers, checkpoint first and then append:

```js
await log.append("provider.switch", {
  from: previous,
  to: next,
  checkpoint: checkpointCommit,
});
```

Derive the current provider from canonical events, not mutable metadata. Rollback by cleaning the disposable clone, loading the selected checkpoint tree into the worktree, resetting the index to `HEAD`, and logging `rollback.completed`.

## 5. Rootless command sandbox

On Linux, execute a shell script through `unshare`:

```sh
unshare --user --map-root-user --mount --pid --fork --net sh -c '...'
```

Inside it:

1. mount a fresh `tmpfs` root;
2. bind `/usr`, `/usr/local`, and `/etc` read-only;
3. bind only the disposable workspace read-write at `/workspace`;
4. mount fresh `/tmp` and `/proc`, plus minimal `/dev` devices;
5. `chroot` into the temporary root;
6. clear the environment and execute from `/workspace` through `timeout 60`.

Omit `--net` only for one explicitly approved network action. Always remove the temporary root in a trap. Validate capability first:

```sh
unshare --user --map-root-user --net true
```

## 6. Structured tools and path safety

Implement exactly:

```text
list search read patch write move remove exec test diff checkpoint
```

For every path:

- require a relative path;
- resolve it below the workspace root;
- walk every existing component with `lstat` and reject symlinks;
- reject traversal and absolute paths;
- exclude `.git` and `node_modules` from recursive list/search;
- bound file, search, diff, stdout, and stderr sizes.

Use exact-once text replacement for `patch`. Require command arguments as a non-empty string array. Force `test` to network-denied mode.

Mutating requests need stable operation IDs. If an ID already completed with the same tool and arguments, return its recorded result with `deduplicated: true`. If the ID refers to different input—or only an incomplete prior attempt—reject it rather than risk repeating an edit.

```js
if (priorRequest && different(priorRequest, { tool, args }))
  throw new Error(`Operation ID conflict: ${id}`);
if (priorResult) return { ...priorResult, deduplicated: true };
if (priorRequest) throw new Error(`Operation ID has an incomplete prior attempt: ${id}`);
```

## 7. Provider adapters

All adapters return text containing one JSON decision. Providers never receive Everdawn's mutation or shell capabilities directly.

**Codex — official SDK and structured output:**

```js
const thread = new Codex().startThread({
  workingDirectory: workspace,
  sandboxMode: "read-only",
  networkAccessEnabled: false,
  webSearchMode: "disabled",
  approvalPolicy: "never",
});
const result = await thread.run(prompt, { outputSchema: DECISION_SCHEMA });
return result.finalResponse;
```

**Claude — Agent SDK with native tools disabled:**

```js
for await (const message of query({
  prompt,
  options: {
    cwd: workspace,
    tools: [], allowedTools: [], settingSources: [],
    permissionMode: "dontAsk", maxTurns: 1,
  },
})) if (message.type === "result" && message.subtype === "success") return message.result;
```

**Direct cloud:** instantiate `openai` with `OPENAI_API_KEY`, optional `EVERDAWN_CLOUD_BASE_URL`, and required `EVERDAWN_CLOUD_MODEL`; call the Responses API.

**Local OpenAI-compatible:** instantiate `openai` with `EVERDAWN_LOCAL_BASE_URL`, optional local key, and `EVERDAWN_LOCAL_MODEL`; call Chat Completions.

Start a fresh provider call each turn. Never resume or transfer a provider's hidden thread.

## 8. Portable agent loop

Build state only from observable artifacts:

```js
{
  run, profile, provider, baseHead, head,
  status: gitStatus,
  diff: gitDiff,
  recentEvents: canonicalEvents.slice(-30)
}
```

Prompt for exactly one object per turn:

```json
{"kind":"tool","id":"stable-id","tool":"read","args":{"path":"README.md"}}
```

or:

```json
{"kind":"final","summary":"what was completed"}
```

Validate the decision, append `provider.decision`, route tool actions through `ToolRunner`, and stop at a bounded `maxSteps`. Because every turn is rebuilt from Git plus canonical events, the next provider can continue after a checkpoint without hidden state.

## 9. CLI wiring

Expose:

```text
create <repo> [--profile ...] [--provider ...]
run <id> <task> [--max-steps N]
switch <id> <provider>
tool <id> <tool> '<json>' [--operation-id ID] [--approve-network]
status <id>
history <id> [--limit N]
rollback <id> [checkpoint]
runs
```

Return JSON on stdout and one JSON error on stderr. `status` shows Git status, final diff, provider, profile, hashes, and recent history. `history` exposes complete bounded action history, including recorded test results.

## 10. Minimum verification

Write focused tests proving:

1. log tampering is detected;
2. all four profiles enforce edit, execution, and per-action network rules;
3. edits persist across provider switches;
4. a repeated operation ID does not repeat an edit, while conflicting reuse is rejected;
5. traversal and symlink escapes fail;
6. rootless commands can modify only the disposable workspace and have no network namespace access;
7. a mocked second provider sees portable state and resumes without duplicate edits;
8. test output, diff, history, and rollback remain observable.

Run:

```sh
npm ci
npm test
npm run check
```

In the current implementation, the expected result is **7 passing tests**. Live Codex, Claude, cloud, and local calls require credentials/running endpoints and need separate contract tests; do not claim them from unit tests alone.

## 11. First production hardening tasks

Keep these out of the first slice, but add them before treating it as a security boundary: concurrent log locking, stronger CPU/memory/process limits, secret redaction, signed checkpoints, platform-specific sandbox backends, and credentialed provider contract tests.

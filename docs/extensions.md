# Extensions

[README](../README.md) · [Commands](commands.md) · [Packages and permissions](packages.md) · [Configuration](configuration.md) · [Hive](hive.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

An extension adds a skill, hooks or MCP servers to a run. It is untrusted: it can only *narrow* what the run allows, and its code runs only in the sandbox.

## Make one

A folder with the file `everdawn-extension.json`:

```json
{
  "id": "org.example.refactor",
  "version": "1.4.2",
  "digest": "sha256:<from `everdawn extension digest <dir>`>",
  "publisher": "org.example",
  "source": "local://extensions/refactor",
  "trust": "reviewed",
  "capabilities": {
    "filesystem": { "read": ["workspace/**"], "write": ["workspace/src/**"] },
    "commands": ["npm"],
    "network": { "allow": [] },
    "secrets": []
  },
  "entrypoints": { "skill": "SKILL.md", "hooks": { "pre_plan": "hooks/pre-plan.js" } },
  "requires_approval": ["filesystem.remove"]
}
```

```bash
everdawn extension digest <dir>          # prints the digest for the manifest
everdawn extension add <run-id> <dir>    # checks it and adds it to the run
```

- The digest covers every file and the manifest. Any change breaks it.
- Unknown fields and symbolic links are errors. `trust` is `untrusted`, `reviewed` or `trusted`.
- Only a person can add an extension; agents have no tool for it.
- `secrets` is recorded but has no effect yet.

## What it may touch

Every call must pass the run's profile, then **every** extension:

| Tool | Checked against |
|---|---|
| `read` | `filesystem.read` glob matches the file |
| `list`, `search`, `diff` | `filesystem.read` has a `<dir>/**` glob covering the whole subtree |
| `write`, `patch`, `move` (both ends) | `filesystem.write`; approval `filesystem.write` if required |
| `remove` | `filesystem.write` (subtree if recursive); approval `filesystem.remove` if required |
| `exec`, `test` | program basename in `commands`; approval `commands.exec` if required |
| `exec` with network | non-empty `network.allow`; approval `network` if required; the list of hosts is not enforced |
| `history`, `checkpoint` | not restricted |

A person gives an approval for one command: `everdawn tool <run-id> remove '{"path":"src/x.js"}' --approve filesystem.remove`. Agents never get one.

## Skills

The text of `skill` (at most 32 KiB) is added after Everdawn's own rules, marked as untrusted, in a block that it can't close itself. This lowers the risk of prompt injection but can't remove it. The gate is the real protection.

## MCP servers

```json
"entrypoints": { "mcp": { "notes": { "command": ["node", "/extension/server.js"] } } }
```

Agents use the tool `mcp` with `{"server": "org.example.notes/notes", "method": "tools/list"}` or `"tools/call"`. The server starts once per call, speaks over stdio, and has 60 seconds.

| Guarantee | How |
|---|---|
| Never runs on the host, never has network | same sandbox as `exec` |
| Runs exactly the pinned code | verified bytes copied to a private dir; tampering refused |
| Cannot modify itself | `/extension` is read-only |
| Gated like exec | profiles `test` / `network-approved`; program in every extension's `commands`; `commands.exec` approval |
| Output treated as untrusted | results carry `untrusted: true` and `origin`; 256 KiB cap; non-JSON output fails |
| No reverse channel | server-to-client requests (sampling, roots) get error `-32601` |

## Hooks

```json
"entrypoints": { "hooks": { "pre_tool": { "command": ["node", "/extension/hooks/pre-tool.js"] } } }
```

A hook reads one JSON event and prints one JSON answer:

| Event | Input | Answer | Effect |
|---|---|---|---|
| `pre_plan` | `{event, run, task}` | `{"decision":"allow","message":"…"}` or `deny` | message joins the prompt as fenced untrusted text; `deny` stops the run |
| `pre_tool` | `{event, run, tool, args}` | `{"decision":"allow"}` or `{"decision":"deny","reason":"…"}` | `deny` vetoes the call; it runs after profile and scopes, so it can never grant |

A hook can refuse but never allow. Its file changes are thrown away, it has 10 seconds, and any failure counts as a refusal. Hooks need the profile `test` or `network-approved`.

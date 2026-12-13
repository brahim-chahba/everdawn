---
tags:
  - everdawn
  - stage
  - stage-6
stage: 6
state: in-progress
updated: 2026-12-13
---

# Stage 06 — Extensibility

Extensions (skills, hooks, later MCP servers) are **untrusted until proven otherwise** ([[harness-Everd]]). Built in four slices, smallest first:

| Slice | Scope | Runs extension code? | State |
|---|---|---|---|
| 1 | Manifest + digest pinning, CLI-only registration | No | **Done** |
| 2 | Capability scopes: tool calls checked against the active extension; it can only narrow the run's profile | No | Next |
| 3 | `SKILL.md` into the prompt, marked untrusted with its origin visible | No | — |
| 4 | MCP client, then hooks (sandboxed) | Yes, sandboxed | — |

## Slice 1 — manifest and pinning

An extension is a folder with `everdawn-extension.json` (JSON rather than YAML: no parser dependency, same fields as the design):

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

- **Digest** covers every file **and the manifest itself** (canonical JSON, minus its own `digest` field). Changing code, the skill text, or the declared capabilities breaks the pin.
- **Strict validation:** unknown fields are errors, not ignored; `trust` ∈ `untrusted | reviewed | trusted`; entry points must be real files inside the folder; symlinks anywhere are rejected.
- **Registration is CLI-only** (`everdawn extension add <run-id> <dir>`) and recorded as an `extension.registered` event. The agent has no tool for it (no self-modifying policy).
- **Pinned per run:** the same id with a different digest is refused for the rest of the run; re-adding the same digest is deduplicated.

Commands:

```bash
node src/cli.js extension digest <dir>          # print the digest to put in the manifest
node src/cli.js extension add <run-id> <dir>    # validate, verify digest, record in the run
```

Evidence: `test/extensions.test.js` (5 tests). Found during the slice: the first digest design excluded the manifest, so capabilities could be widened without breaking the pin; fixed and covered by a test.

## Open items

- One unreproduced failure of *exec results record why a command stopped* (1 in ~45 runs, 0 in 16 runs under parallel stress). Assertions now report id, exit code, signal and stderr, so the next occurrence is diagnosable.

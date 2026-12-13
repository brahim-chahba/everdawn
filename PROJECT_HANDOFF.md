## Active pre-alignment

- **Agent/status:** Claude Code — HANDED OFF (2026-12-13). Next agent may take the baton by rewriting this entry.
- **Result:** Stage 6 slices 2, 3 and 4a done. (2) `authorizeExtensions` narrows every tool call to each registered extension's declared filesystem/commands/network scopes; approvals only via human `tool … --approve <action>`. (3) Skills re-verified per run and fenced in the prompt as untrusted (per-run nonce, origin shown, 32 KiB cap). (4a) `mcp` tool: extension-declared MCP servers run only inside the sandbox from a verified read-only copy at `/extension`; results labelled untrusted.
- **Verified:** Full `npm test` = **45/45, 0 skipped** (twice); CI mode 36 pass / 9 skip; `npm run check`, `git diff --check` pass; read-only `/extension` mutation-checked.
- **Scope:** Local commits, not pushed. Stack: `feat/extension-manifest` (9e856e8, one commit ahead of origin) → `feat/extension-scopes` → `feat/extension-skills` → `feat/mcp-client`. Merge in order with "Create a merge commit". Note: always `git branch --show-current` before committing — the tree is shared.
- **Checkpoint:** Stage 6 slice 4b — lifecycle hooks (`entrypoints.hooks`) run only inside the sandbox, same model as MCP. Notes: `Everdawn-vault/Stages/06 - Extensibility.md`. Row 17 deferred. Graphify stale for `src/`, `test/` and vault changes.

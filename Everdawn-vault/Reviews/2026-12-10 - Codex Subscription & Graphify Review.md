# Build Review: 2026-12-10 — Codex Subscription + Graphify Knowledge Graph

## Overview
Implemented **Codex subscription authentication** for Everdawn's external agent adapter, verified SubQ Savant 1.4 as the cloud provider, and generated a full **Graphify knowledge graph** of the Everdawn-harness repository.

## What We Did

### 1. Codex Subscription Authentication
- **Implemented** isolated Codex authentication via `CODEX_HOME=.everdawn/auth/codex`
- **Device-code flow**: `codex login --device-auth` with one-time codes
- **Verified** tokens stored in `.everdawn/auth/codex/auth.json` (ChatGPT auth mode)
- **Integration**: Updated `providers.js` `externalAgentEnv()` to strip all secrets and set `CODEX_HOME` per-run

### 2. SubQ Savant 1.4 as Cloud Provider
- **Discovered** `SUBQ_AI` key in project `.env`
- **Live test**: `GET /v1/models` + minimal completion → **passed**
- **Configuration** (no code changes needed):
  ```env
  SUBQ_API_KEY=...
  EVERDAWN_CLOUD_BASE_URL=https://api.subq.ai/v1
  EVERDAWN_CLOUD_MODEL=subq-savant-1.4
  ```
- **Cost**: Currently free per published pricing (preview); treat as temporary

### 3. Provider Cost & Auth Strategy (Documented)
| Provider | Auth Method | Billing |
|----------|-------------|---------|
| Codex | ChatGPT subscription | Included in plan |
| Claude | Claude Pro/Max/Ultra | Included in plan |
| Cloud | SubQ API key | Currently free (preview) |
| Local | Ollama/OpenAI-compatible | Hardware only |

### 4. Graphify Knowledge Graph
- **Corpus**: 28 files, ~30,508 words
- **Extraction**: 126 AST nodes (code) + 20 semantic nodes (docs) = **146 merged**
- **Edges**: 256 AST + 28 semantic = **284 edges**
- **Communities**: 9 detected (6 significant, 3 thin)
- **Outputs**: `graphify-out/GRAPH_REPORT.md`, `graphify-out/obsidian/` vault, `graphify-out/graph.html`

---

## Problems Faced

### 1. RTK Unavailable in Recreated Container
- **Issue**: `rtk` command not found; wrapper scripts missing after container restart
- **Impact**: Could not use token-efficient RTK commands for exploration
- **Resolution**: Used focused `run_command`, `read_file`, `git_status` directly; worked within token budget

### 2. Codex Subscription Usage Limit Hit
- **Issue**: Live Codex adapter test failed with "You've hit your usage limit. Upgrade to Pro..."
- **Impact**: Could not verify end-to-end Codex agent execution
- **Resolution**: **Authentication is confirmed working** (tokens present, login successful); limit is a quota issue, not a code issue. Documented as known constraint.

### 3. Graphify Semantic Subagent Failed Silently
- **Issue**: Delegated subagent did not produce `.graphify_semantic_new.json`
- **Impact**: Semantic extraction from docs had to be manually constructed
- **Resolution**: Built semantic nodes/edges/hyperedges from key documentation files (First-build.md, harness-Everd.md, etc.) using a scripted approach

### 4. Graphify Cache API Mismatch
- **Issue**: `check_semantic_cache` signature changed (returns 4 values, not 3)
- **Resolution**: Read signature via `inspect` and adjusted unpacking

### 5. ES Module / CommonJS Conflicts
- **Issue**: Quick inline tests failed due to `require()` vs `import` in ESM project
- **Resolution**: Used proper ES module test files and CLI entry points instead

---

## How We Solved It

| Problem | Solution |
|---------|----------|
| No RTK | Direct focused commands; avoided broad listings |
| Codex quota limit | Confirmed auth works; documented as quota constraint |
| Silent subagent failure | Manual semantic extraction from known doc files |
| Cache API change | Runtime signature inspection; fixed unpacking |
| Module format errors | Used `create_file` for test scripts; used CLI for integration tests |

---

## Improvements & Proposals

### Immediate (Next Steps)
1. **Claude subscription login** — run `claude auth login` with `CLAUDE_CONFIG_DIR=.everdawn/auth/claude`; capture OAuth code if needed
2. **Provider contract validation** — run full test suite (`npm test`) covering all 4 providers with live adapters
3. **Checkpoint handoff test** — validate Codex → Cloud → Codex and Claude → Cloud → Claude checkpoint cycles
4. **Fix provider key resolution** — update `providers.js` cloud adapter to prefer `EVERDAWN_CLOUD_API_KEY` → `SUBQ_API_KEY` → `OPENAI_API_KEY` cleanly

### Short-term
5. **Graphify incremental updates** — add `--update` hook to re-extract only changed files after each build step
6. **Obsidian vault integration** — link `graphify-out/obsidian/` into main Everdawn-vault for unified navigation
7. **Subscription quota monitoring** — add usage tracking to prevent mid-run failures
8. **Local provider (Ollama)** — defer to end as requested; prepare `EVERDAWN_LOCAL_BASE_URL=http://host.docker.internal:11434/v1`

### Architectural
9. **Provider-neutral auth abstraction** — extract `externalAgentEnv()` into a shared module for reuse across run profiles
10. **Cost tracking per provider** — extend Graphify cost.json to track API calls per provider type
11. **Automated review generation** — template this review format as a Graphify post-step hook

---

## Graphify Insights (from GRAPH_REPORT.md)

### God Nodes (Core Abstractions)
1. **ToolRunner** (18 edges) — central tool orchestration
2. **main()** (14 edges) — CLI entry, dispatches to all subsystems
3. **createRun()** (11 edges) — workspace initialization
4. **callProvider()** (8 edges) — provider switching hub
5. **safePath()** (8 edges) — filesystem security boundary
6. **git()** (8 edges) — version control operations
7. **observableState()** (8 edges) — run state exposure
8. **runAgent()** (7 edges) — agent loop driver
9. **EventLog** (7 edges) — audit trail
10. **switchProvider()** (7 edges) — hot-swap providers mid-run

### Key Hyperedges (Architectural Groups)
- **First Build Provider Adapters** (0.95): Codex, Claude, Cloud, Local
- **First Build Infrastructure** (0.95): Checkpoint, Sandbox, Policy, Workspace, Switching, EventLog
- **Subscription Authentication Layer** (0.90): Codex/Claude adapters + auth implementations

### Surprising Connections (Cross-Community Bridges)
- `fixture()` → `createRun()` (test ↔ workspace)
- `main()` → `ToolRunner` (CLI ↔ tools)
- `loadRun()` → `EventLog` (workspace ↔ audit)
- `runAgent()` → `observableState()` (agent ↔ workspace)
- `main()` → `runAgent()` (CLI ↔ agent)

### Communities Needing Attention (Low Cohesion)
- **Tool Runner & Policy Engine** (0.11) — consider splitting policy from tool execution
- **Everdawn Architecture & Concepts** (0.15) — doc concepts mixed with code
- **Provider Implementations** (0.15) — provider logic could be more modular
- **Package Configuration** (0.12) — standard npm structure, low internal connectivity

---

## Next Build Step
**Claude subscription authentication** → **Full provider contract test run** → **Checkpoint handoff validation** → **Graphify update** → **Obsidian review**

---

*Generated by Graphify + manual review. See `graphify-out/GRAPH_REPORT.md` for full audit trail.*
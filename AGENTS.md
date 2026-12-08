# Everdawn Harness — Agent Guidance

## Default skill stack, ranked

1. **token-saviour** — route each coding task to the most token-efficient tools before exploring or implementing.
2. **ponytail** — default coding mode; make the smallest complete, tested change without speculative abstractions.
3. **rtk-token-saver** — use RTK for repository listings, searches, Git output, builds, tests, linters, logs, and other noisy commands.
4. **investigate-codebase** — use for architecture, behavior tracing, blast-radius analysis, and unfamiliar subsystems; not for routine edits.
5. **pre-alignment** — use before substantive work once this becomes a shared multi-agent repository and has a canonical handoff file.
6. **diagram-design** — use when architecture or flows are easier to validate visually.
7. **graphify** — use only when a knowledge graph materially improves understanding of a large codebase or document set.

Use **web-search** only for current facts, package choices, or external documentation. Use other installed skills only when the task directly matches them.

## Verified tooling

RTK is installed and verified as **v1.3.0** at:

```text
/home/node/.local/bin/rtk
```

Use that exact binary when `rtk` is absent from the non-login shell `PATH`; do not repeat the mistaken conclusion that RTK is unavailable.

## Working rules

- Apply **token-saviour + ponytail** before code generation.
- Prefer RTK for noisy terminal work; fall back to direct commands only when RTK is unsupported, fails, or hides required detail.
- Do not combine multiple code-understanding tools for the same task.
- Add no dependency, abstraction, service, or project scaffolding without a current requirement.
- Verify every change with the smallest relevant check before calling it complete.

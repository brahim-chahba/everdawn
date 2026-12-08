## 1. Complete Evolutionary Timeline

| Stage | Project State                   | Description                                                       | Focus            |
| ----- | ------------------------------- | ----------------------------------------------------------------- | ---------------- |
| 00    | ~~Research & Pre-design         | Understand the architecture and establish requirements.           | Current Stage    |
| 01    | Basic CLI Harness               | A functional terminal-based coding assistant.                     | Foundation       |
| 02    | Universal AI Harness            | Integrate Codex, Claude Code, APIs, and local models.             | Interoperability |
| 03    | Secure Execution Harness        | Sandboxing, permissions, and controlled execution.                | Security         |
| 04    | Extensible AI Harness           | Skills, plugins, MCP, and reusable workflows.                     | Extensibility    |
| 05    | Intelligent Coding Harness      | Context management, memory, planning, and routing.                | Intelligence     |
| 06    | Self-Correcting Coding Agent    | Verification, debugging, and iterative correction.                | Reliability      |
| 07    | Multi-Agent Development System  | Specialized agents working together.                              | Collaboration    |
| 08    | Autonomous Development Platform | End-to-end autonomous software development workflows.             | Autonomy         |
| 09    | Advanced Agentic AI Ecosystem   | Persistent, adaptive, and governed AI development infrastructure. | Long-Term Vision |
# Actionable first build specification

The best first target is not “autonomous programmer.” It is:

```text
A local CLI harness that can:

1. create an isolated disposable Git workspace
2. run under one of four profiles:
      read-only / edit / test / network-approved
3. integrate:
      Codex through an official structured interface
      Claude through the Agent SDK
      one direct cloud model API
      one local OpenAI-compatible model
4. expose structured:
      list / search / read / patch / write /
      move / remove / exec / test / diff / checkpoint
5. route every sensitive action through policy
6. execute commands in a rootless, network-denied sandbox
7. record an append-only canonical event log
8. checkpoint before provider switches
9. transfer only portable observable state
10. resume on the second provider without losing or duplicating edits
11. show the final diff, test results and action history
12. roll back cleanly
```

Once that works reliably, the next layer is skills/MCP and stronger sandboxing—not multi-agent autonomy.

The central architecture can therefore be summarized as:

```text
                HUMAN CONTROL
                     │
             ┌───────▼───────┐
             │     TASK      │
             │  ORCHESTRATOR │
             └───────┬───────┘
                     │
       ┌─────────────┼──────────────┐
       │             │              │
       ▼             ▼              ▼
   POLICY          STATE         CONTEXT
       │             │              │
       └──────┬──────┴──────┬───────┘
              │             │
        ┌─────▼─────┐ ┌─────▼───────────────┐
        │ EXECUTION │ │   AGENT ADAPTERS    │
        │  BROKER   │ │ Codex / Claude Code │
        └─────┬─────┘ └─────┬───────────────┘
              │             │
              │      ┌──────▼───────────────┐
              │      │  NATIVE MODEL LOOP   │
              │      │ Cloud APIs / Local   │
              │      └──────┬───────────────┘
              │             │
              └──────┬──────┘
                     ▼
               CANONICAL EVENTS
                     │
                     ▼
             CHECKPOINT / VERIFY
                     │
                     ▼
             DIFF / TEST / REVIEW
```

That structure is small enough to build now, strong enough to secure incrementally, and deliberately shaped so that your future autonomous software-development ecosystem can grow **around** it rather than forcing you to replace its foundation.

```text
                     ┌─────────────────────────┐
                     │      CLI / TUI / IDE    │
                     └────────────┬────────────┘
                                  │
                      ┌───────────▼───────────┐
                      │ Task / Agent Runtime  │
                      │     Orchestrator      │
                      └───────┬───────┬───────┘
                              │       │
             ┌────────────────┘       └─────────────────┐
             │                                          │
   ┌─────────▼─────────┐                       ┌────────▼─────────┐
   │ Policy + Approval │                       │ Context + State  │
   │      Engine       │                       │   Event Store    │
   └─────────┬─────────┘                       └────────┬─────────┘
             │                                          │
   ┌─────────▼─────────┐                       ┌────────▼─────────┐
   │ Execution Broker  │                       │ Adapter Registry │
   │ FS / Shell / Git  │                       └───────┬──────────┘
   └─────────┬─────────┘                               │
             │                          ┌───────────────┼───────────────┐
   ┌─────────▼──────────┐               │               │               │
   │ Sandbox / Workspace│        ┌──────▼─────┐  ┌──────▼─────┐ ┌─────▼──────┐
   │ container / VM     │        │ Codex      │  │ Claude Code│ │ Native Loop│
   └────────────────────┘        │ Adapter    │  │ Adapter    │ │ APIs/local │
                                 └────────────┘  └────────────┘ └────────────┘
```

```
harness/
├─ apps/
│  ├─ cli/
│  └─ tui/
│
├─ packages/
│  ├─ core/
│  │  ├─ task-runtime/
│  │  ├─ events/
│  │  ├─ state/
│  │  └─ errors/
│  │
│  ├─ adapters/
│  │  ├─ codex/
│  │  ├─ claude-code/
│  │  ├─ openai/
│  │  ├─ anthropic/
│  │  ├─ openai-compatible/
│  │  ├─ ollama/
│  │  └─ local/
│  │
│  ├─ agent-loop/
│  │  ├─ planner/
│  │  ├─ context/
│  │  ├─ tools/
│  │  └─ budgets/
│  │
│  ├─ policy/
│  ├─ approvals/
│  ├─ workspace/
│  ├─ skills/
│  ├─ mcp/
│  ├─ telemetry/
│  ├─ evals/
│  └─ config/
│
├─ runners/
│  ├─ container-runner/
│  └─ broker-protocol/
│
├─ schemas/
│  ├─ events/
│  ├─ config/
│  └─ capabilities/
│
└─ tests/
   ├─ unit/
   ├─ integration/
   ├─ switching/
   ├─ sandbox/
   └─ evals/
```

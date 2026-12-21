#!/usr/bin/env node
import { readdir } from "node:fs/promises";
import path from "node:path";
import { loadEnvFile } from "node:process";
import { contextUsage, runAgent } from "./agent.js";
import { extensionDigest, registerExtension } from "./extensions.js";
import { addNote, loadMemory, removeNote, repoKey } from "./memory.js";
import { checkProviderHealth } from "./provider-health.js";
import { ToolRunner } from "./tools.js";
import { createRun, homeDirectory, loadRun, observableState, rollback, switchProvider } from "./workspace.js";

try {
  loadEnvFile(path.resolve(import.meta.dirname, "..", ".env"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

function option(args, name, fallback) {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1];
}

const flags = new Set(["--approve-network", "--global"]);

function positional(args) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index].startsWith("--")) index += flags.has(args[index]) ? 0 : 1;
    else values.push(args[index]);
  }
  return values;
}

function output(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function usage() {
  return `Everdawn\n\nCommands:\n  create <git-repo> [--profile read-only|edit|test|network-approved] [--provider codex|claude|cloud|local]\n  health <provider> [--workspace path]\n  run <run-id> <task> [--max-steps N]\n  switch <run-id> <provider>\n  tool <run-id> <tool> '<json-args>' [--operation-id ID] [--approve-network] [--approve action,...]\n  status <run-id>\n  history <run-id> [--limit N]\n  rollback <run-id> [checkpoint]\n  runs\n  extension digest <dir>\n  extension add <run-id> <dir>\n  memory list [--repo path]\n  memory add <text> [--global] [--repo path]\n  memory rm <note-id> [--global] [--repo path]\n`;
}

async function main(argv) {
  const command = argv[0];
  const args = argv.slice(1);
  const values = positional(args);
  if (!command || command === "help" || command === "--help") {
    process.stdout.write(usage());
    return;
  }
  if (command === "create") {
    const run = await createRun(path.resolve(values[0] ?? "."), option(args, "--profile", "edit"), option(args, "--provider", "codex"));
    output({ id: run.id, workspace: run.workspace, profile: run.profile });
    return;
  }
  if (command === "health") {
    const health = await checkProviderHealth(values[0], path.resolve(option(args, "--workspace", ".")));
    output(health);
    if (!health.ok) process.exitCode = 1;
    return;
  }
  if (command === "runs") {
    let ids = [];
    try { ids = await readdir(path.join(homeDirectory(), "runs")); } catch (error) { if (error.code !== "ENOENT") throw error; }
    output({ runs: ids.sort() });
    return;
  }
  // Registering extensions is a human CLI action only; the agent's tool surface has no such tool.
  if (command === "extension" && values[0] === "digest") {
    output({ digest: await extensionDigest(path.resolve(values[1] ?? ".")) });
    return;
  }
  if (command === "extension" && values[0] === "add") {
    output(await registerExtension(await loadRun(values[1]), values[2] ?? "."));
    return;
  }
  // Memory is managed by the owner here; the only agent path is the repository-scoped `remember` tool.
  if (command === "memory") {
    const key = await repoKey(path.resolve(option(args, "--repo", ".")));
    const scope = args.includes("--global") ? "global" : key;
    if (values[0] === "list") output({ repoKey: key, ...await loadMemory(homeDirectory(), key) });
    else if (values[0] === "add") output(await addNote(homeDirectory(), scope, values.slice(1).join(" "), "owner"));
    else if (values[0] === "rm") output(await removeNote(homeDirectory(), scope, values[1]));
    else throw new Error("memory needs list, add or rm");
    return;
  }
  const run = await loadRun(values[0]);
  // Approvals come only from a human typing a single `tool` command; `run` (the agent loop) never gets any.
  const context = {
    approveNetwork: command === "tool" && args.includes("--approve-network"),
    approvals: command === "tool" ? (option(args, "--approve", "") ?? "").split(",").filter(Boolean) : [],
  };
  const tools = new ToolRunner(run, context);
  if (command === "switch") output(await switchProvider(run, values[1]));
  else if (command === "tool") output(await tools.invoke(values[1], JSON.parse(values[2] ?? "{}"), { operationId: option(args, "--operation-id") }));
  else if (command === "run") output(await runAgent(run, tools, values.slice(1).join(" "), { maxSteps: Number(option(args, "--max-steps", 20)) }));
  else if (command === "status") output({ ...await observableState(run), context: contextUsage(await run.log.read()) });
  else if (command === "history") output(await tools.invoke("history", { limit: Number(option(args, "--limit", 50)) }));
  else if (command === "rollback") output({ checkpoint: await rollback(run, values[1]) });
  else throw new Error(`Unknown command: ${command}`);
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${JSON.stringify({ error: error.message })}\n`);
  process.exitCode = 1;
});

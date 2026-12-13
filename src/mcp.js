import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifiedSnapshot } from "./extensions.js";

// Minimal MCP client (stdio, newline-delimited JSON-RPC 2.0). Each call starts the server inside
// the sandbox, performs the initialize handshake, sends one request and closes stdin. The server
// therefore never runs on the host, never has network, and its workspace writes sync back like exec.
const sandboxScript = fileURLToPath(new URL("./sandbox.sh", import.meta.url));
const PROTOCOL_VERSION = "2025-06-18";
const OUTPUT_LIMIT = 256 * 1024;

// Run the exact bytes that were verified against the pin, not whatever is on disk later.
async function materialize(contents) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "everdawn-ext-"));
  for (const [file, data] of contents) {
    const target = path.join(dir, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data, { mode: 0o555 });
  }
  return dir;
}

function session(workspace, extensionDir, command, method, params) {
  return new Promise((resolve, reject) => {
    const child = spawn("sh", [sandboxScript, workspace, "deny", ...command], {
      env: { ...process.env, EVERDAWN_SANDBOX_EXTENSION_DIR: extensionDir },
      stdio: ["pipe", "pipe", "pipe", "pipe"],
    });
    let buffer = "";
    let stderr = "";
    let status = "";
    let size = 0;
    let result;
    let failure;
    const send = (message) => { if (child.stdin.writable) child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`); };
    // Closing stdin asks the server to exit; destroying stdout makes a runaway writer hit EPIPE.
    const stop = (error) => {
      failure ??= error;
      child.stdin.end();
      if (error) child.stdout.destroy();
    };

    function handle(message) {
      if (message.method !== undefined) {
        // Server-to-client requests (sampling, roots, elicitation) are not served.
        if (message.id !== undefined) send({ id: message.id, error: { code: -32601, message: "Everdawn does not serve client requests" } });
        return;
      }
      if (message.id === 1) {
        if (message.error) return stop(new Error(`MCP initialize failed: ${message.error.message}`));
        send({ method: "notifications/initialized" });
        send({ id: 2, method, params });
      } else if (message.id === 2) {
        if (message.error) return stop(new Error(`MCP error ${message.error.code}: ${message.error.message}`));
        result = message.result;
        stop();
      }
    }

    child.stdin.on("error", () => {});
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4096); });
    child.stdio[3].on("data", (chunk) => { status += chunk; });
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > OUTPUT_LIMIT) return stop(new Error(`MCP server output exceeded ${OUTPUT_LIMIT} bytes`));
      buffer += chunk;
      for (let index = buffer.indexOf("\n"); index >= 0; index = buffer.indexOf("\n")) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        let message;
        try { message = JSON.parse(line); } catch { return stop(new Error("MCP server wrote non-JSON output to stdout")); }
        handle(message);
      }
    });
    child.on("error", reject);
    child.on("close", () => {
      const stopReason = status.trim() || "sandbox-error";
      if (failure) return reject(failure);
      if (result === undefined) return reject(new Error(`MCP server ended without a response (stopReason ${stopReason}): ${stderr.trim()}`));
      resolve({ result, stopReason });
    });

    send({ id: 1, method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "everdawn", version: "0.1.0" } } });
  });
}

// Runs `action(dir)` with a private, verified copy of the extension; refuses a changed extension.
export async function withVerifiedCopy(extension, action) {
  const { contents } = await verifiedSnapshot(extension);
  const dir = await materialize(contents);
  try {
    return await action(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function callMcp(workspace, server, method, params) {
  return withVerifiedCopy(server.extension, (dir) => session(workspace, dir, server.command, method, params));
}

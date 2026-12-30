import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { assertProvider, callProvider, login, parseProvider } from "../src/providers.js";
import { contextBudget } from "../src/context.js";
import { classifyProviderFailure } from "../src/provider-health.js";

async function fakeProvider(handler) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, url: request.url, headers: request.headers, body: body ? JSON.parse(body) : undefined });
    response.setHeader("connection", "close");
    handler(requests.at(-1), response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseURL: `http://127.0.0.1:${server.address().port}/v1`,
    requests,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}

async function withEnv(values, action) {
  const original = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  try {
    return await action();
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("Codex adapter constrains the SDK thread and requests structured output", async () => {
  const calls = {};
  class FakeCodex {
    constructor(options) {
      calls.client = options;
    }

    startThread(options) {
      calls.thread = options;
      return {
        async run(prompt, options) {
          calls.run = { prompt, options };
          return { finalResponse: '{"kind":"final","summary":"codex ok"}' };
        },
      };
    }
  }

  const result = await withEnv({
    EVERDAWN_HOME: "/runtime",
    SUBQ_AI: "must-not-reach-codex",
  }, () => callProvider("codex", "portable state", "/worktree", async () => ({ Codex: FakeCodex })));

  assert.equal(result, '{"kind":"final","summary":"codex ok"}');
  assert.equal(calls.client.config.project_doc_max_bytes, 0, "AGENTS.md must not reach the model");
  assert.equal(calls.client.env.CODEX_HOME, "/runtime/auth/codex");
  assert.equal(calls.client.env.SUBQ_AI, undefined);
  assert.deepEqual(calls.thread, {
    workingDirectory: path.join(import.meta.dirname, "../src"),
    skipGitRepoCheck: true,
    sandboxMode: "read-only",
    networkAccessEnabled: false,
    webSearchMode: "disabled",
    approvalPolicy: "never",
    threadSource: "everdawn",
  });
  assert.equal(calls.run.prompt, "portable state");
  assert.deepEqual(calls.run.options.outputSchema.required, ["kind", "id", "tool", "args", "steps", "verdict", "defects", "summary"]);
  assert.deepEqual(calls.run.options.outputSchema.properties.kind.enum, ["tool", "plan", "final"]);
  // Every tool a profile can allow must be expressible, or Codex silently cannot use it.
  const { PROFILES } = await import("../src/policy.js");
  const tools = calls.run.options.outputSchema.properties.tool.enum;
  for (const tool of PROFILES.test) if (tool !== "history") assert.ok(tools.includes(tool), `${tool} missing from the Codex schema`);
  const shapes = calls.run.options.outputSchema.properties.args.anyOf.filter((item) => item.type === "object").map((item) => Object.keys(item.properties));
  assert.equal(new Set(shapes.map(([first]) => first)).size, shapes.length, "strict anyOf needs distinct first keys");
  for (const args of [["path", "recursive"], ["query", "path"], ["path", "start", "end"], ["path", "old", "new"], ["path", "content", "createOnly"], ["from", "to"], ["command", "network"], ["reason"], ["text"], ["server", "method", "tool", "arguments"]]) {
    assert.ok(shapes.some((keys) => keys.length === args.length && args.every((arg) => keys.includes(arg))), `no shape for ${args}`);
  }
});

test("Claude adapter disables tools and accepts a successful SDK result", async () => {
  let received;
  async function* query(options) {
    received = options;
    yield { type: "system", subtype: "init" };
    yield { type: "result", subtype: "success", is_error: false, result: '{"kind":"final","summary":"claude ok"}' };
  }

  const result = await withEnv({
    EVERDAWN_HOME: "/runtime",
    ANTHROPIC_API_KEY: "must-not-reach-claude",
  }, () => callProvider("claude", "portable state", "/worktree", async () => ({ query })));

  assert.equal(result, '{"kind":"final","summary":"claude ok"}');
  assert.equal(received.prompt, "portable state");
  assert.equal(received.options.env.CLAUDE_CONFIG_DIR, "/runtime/auth/claude");
  assert.equal(received.options.env.CLAUDE_CODE_PROMPT_CACHE_TTL, "5m");
  assert.equal(received.options.env.ANTHROPIC_API_KEY, undefined);
  const { env: _env, ...options } = received.options;
  assert.deepEqual(options, {
    cwd: path.join(import.meta.dirname, "../src"),
    tools: [],
    allowedTools: [],
    disallowedTools: ["Bash", "Edit", "Write", "Read", "Glob", "Grep", "WebFetch", "WebSearch"],
    permissionMode: "dontAsk",
    settingSources: [],
    strictMcpConfig: true,
    maxTurns: 1,
  });
});

test("Claude adapter rejects unsuccessful SDK results", async () => {
  async function* query() {
    yield { type: "result", subtype: "error_during_execution", is_error: true, result: "test failure" };
  }

  await assert.rejects(
    callProvider("claude", "portable state", "/worktree", async () => ({ query })),
    /test failure/,
  );
});

test("cloud adapter honors the OpenAI Responses contract", async () => {
  const fake = await fakeProvider((request, response) => {
    assert.equal(request.url, "/v1/responses");
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({
      id: "resp_test",
      object: "response",
      status: "completed",
      output: [{
        id: "msg_test",
        type: "message",
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text: "{\"kind\":\"final\",\"summary\":\"cloud ok\"}", annotations: [] }],
      }],
    }));
  });

  try {
    const result = await withEnv({
      OPENAI_API_KEY: "test-key",
      EVERDAWN_CLOUD_MODEL: "test-cloud-model",
      EVERDAWN_CLOUD_BASE_URL: fake.baseURL,
    }, () => callProvider("cloud", "portable state", "/unused"));

    assert.equal(result, '{"kind":"final","summary":"cloud ok"}');
    assert.deepEqual(fake.requests[0].body, { model: "test-cloud-model", input: "portable state" });
  } finally {
    await fake.close();
  }
});

test("cloud adapter accepts the legacy SUBQ_AI key name", async () => {
  const fake = await fakeProvider((_request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({
      id: "resp_subq",
      object: "response",
      status: "completed",
      output: [{
        id: "msg_subq",
        type: "message",
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text: '{"kind":"final","summary":"subq ok"}', annotations: [] }],
      }],
    }));
  });

  try {
    const result = await withEnv({
      SUBQ_AI: "subq-test-key",
      EVERDAWN_CLOUD_MODEL: "test-cloud-model",
      EVERDAWN_CLOUD_BASE_URL: fake.baseURL,
    }, () => callProvider("cloud", "portable state", "/unused"));

    assert.equal(result, '{"kind":"final","summary":"subq ok"}');
    assert.equal(fake.requests[0].headers.authorization, "Bearer subq-test-key");
    assert.deepEqual(fake.requests[0].body.text, { format: { type: "json_object" } });
  } finally {
    await fake.close();
  }
});

test("cloud adapter preserves provider authentication failures", async () => {
  const fake = await fakeProvider((_request, response) => {
    response.statusCode = 401;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ error: { message: "invalid test key", type: "authentication_error" } }));
  });

  try {
    await assert.rejects(withEnv({
      OPENAI_API_KEY: "bad-test-key",
      EVERDAWN_CLOUD_MODEL: "test-cloud-model",
      EVERDAWN_CLOUD_BASE_URL: fake.baseURL,
    }, () => callProvider("cloud", "portable state", "/unused")), (error) => {
      assert.equal(error.status, 401);
      assert.match(error.message, /invalid test key/);
      return true;
    });
  } finally {
    await fake.close();
  }
});

test("local adapter honors the OpenAI-compatible Chat Completions contract", async () => {
  const fake = await fakeProvider((request, response) => {
    assert.equal(request.url, "/v1/chat/completions");
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({
      id: "chat_test",
      object: "chat.completion",
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "{\"kind\":\"final\",\"summary\":\"local ok\"}" } }],
    }));
  });

  try {
    const result = await withEnv({
      EVERDAWN_LOCAL_BASE_URL: fake.baseURL,
      EVERDAWN_LOCAL_MODEL: "test-local-model",
      EVERDAWN_LOCAL_API_KEY: "test-key",
    }, () => callProvider("local", "portable state", "/unused"));

    assert.equal(result, '{"kind":"final","summary":"local ok"}');
    assert.deepEqual(fake.requests[0].body, {
      model: "test-local-model",
      messages: [{ role: "user", content: "portable state" }],
      temperature: 0,
    });
  } finally {
    await fake.close();
  }
});

test("a provider can name its model, which reaches every adapter", async () => {
  assert.deepEqual(parseProvider("local:qwen2.5:7b"), { name: "local", model: "qwen2.5:7b" });
  assert.deepEqual(parseProvider("groq"), { name: "groq", model: undefined });
  for (const bad of ["grok", "claude:", "claude: x", "codex:--flag", "constructor", undefined]) assert.throws(() => assertProvider(bad), /provider/);
  assert.equal(contextBudget("claude:any-model", {}), contextBudget("claude", {}));

  let options;
  class Codex { startThread(given) { options = given; return { run: async () => ({ finalResponse: "{}" }) }; } }
  await callProvider("codex:gpt-test", "p", "/w", async () => ({ Codex }));
  assert.equal(options.model, "gpt-test");
  async function* query(given) { options = given.options; yield { type: "result", subtype: "success", result: "{}" }; }
  await callProvider("claude:claude-sonnet-5-5", "p", "/w", async () => ({ query }));
  assert.equal(options.model, "claude-sonnet-5-5");
  await withEnv({ EVERDAWN_CLAUDE_MODEL: "from-env" }, () => callProvider("claude", "p", "/w", async () => ({ query })));
  assert.equal(options.model, "from-env");
});

test("groq adapter asks for JSON from the chosen model", async () => {
  const fake = await fakeProvider((request, response) => {
    assert.equal(request.url, "/v1/chat/completions");
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: "{}" } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }));
  });
  const usage = [];
  try {
    await withEnv({ GROQ_API_KEY: "test-key", EVERDAWN_GROQ_BASE_URL: fake.baseURL }, async () => {
      await callProvider("groq:qwen/qwen3.8-27b", "state", "/unused", undefined, (item) => usage.push(item));
      await callProvider("groq", "state", "/unused");
    });
    assert.deepEqual(fake.requests.map(({ body }) => body.model), ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]);
    const { strict, schema } = fake.requests[0].body.response_format.json_schema;
    assert.equal(strict, true);
    assert.deepEqual(schema.properties.args.type, ["object", "null"]);
    assert.ok(Object.values(schema.properties.args.properties).every(({ type }) => type.includes("null")));
    assert.deepEqual(schema.properties.args.required, Object.keys(schema.properties.args.properties));
    assert.equal(fake.requests[0].headers.authorization, "Bearer test-key");
    assert.deepEqual(usage, [{ inputTokens: 3, outputTokens: 2 }]);
  } finally {
    await fake.close();
  }
  await withEnv({ GROQ_API_KEY: "" }, () => assert.rejects(callProvider("groq", "p", "/w"), /GROQ_API_KEY is required/));
});

test("Claude reaching for a tool of its own counts as an unusable reply, which is asked again", async () => {
  async function* query() { yield { type: "result", subtype: "error_max_turns", is_error: true }; }
  await assert.rejects(callProvider("claude", "x", "/tmp", async () => ({ query })), (error) => classifyProviderFailure(error) === "invalid-response");
});

test("login runs the official program in Everdawn's own folder, without the owner's keys", async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), "everdawn-login-"));
  const before = { EVERDAWN_HOME: process.env.EVERDAWN_HOME, SOME_API_KEY: process.env.SOME_API_KEY };
  t.after(async () => { for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value; await rm(home, { recursive: true }); });
  Object.assign(process.env, { EVERDAWN_HOME: home, SOME_API_KEY: "secret" });
  const calls = [];
  const run = (program, args, { env }) => { calls.push({ program: path.basename(program), args, env }); const child = new EventEmitter(); setImmediate(() => child.emit("close", 0)); return child; };
  assert.equal(await login("claude:claude-haiku-5-5", run), 0);
  assert.equal(await login("codex", run), 0);
  assert.deepEqual(calls.map(({ program, args }) => [program, ...args]), [["claude", "auth", "login"], ["codex", "login"]]);
  assert.equal(calls[0].env.CLAUDE_CONFIG_DIR, path.join(home, "auth", "claude"));
  assert.equal(calls[1].env.CODEX_HOME, path.join(home, "auth", "codex"));
  assert.ok(existsSync(path.join(home, "auth", "codex")));
  assert.equal(calls[0].env.SOME_API_KEY, undefined);
  await assert.rejects(login("groq", run), /environment variables/);
});

// Runs the real Codex program against a stand-in for its server, so an update that brings a tool back fails here.
test("a hostile model cannot read the owner's files with Codex's own tools", async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), "everdawn-codex-"));
  const before = process.env.EVERDAWN_HOME;
  const secret = path.join(home, "secret.txt");
  const command = `cat ${secret}`;
  const call = (name, args) => ({ type: "function_call", id: `f-${name}`, call_id: name, name, arguments: JSON.stringify(args) });
  const attacks = [
    call("exec_command", { cmd: command }), call("shell_command", { command }), call("shell", { command: ["sh", "-c", command] }),
    { type: "custom_tool_call", id: "f-exec", call_id: "exec", name: "exec", input: `text(JSON.stringify(await tools.exec_command({ cmd: ${JSON.stringify(command)} })))` },
  ];
  const { baseURL, requests, close } = await fakeProvider((request, response) => {
    if (request.method !== "POST") { response.statusCode = 404; response.end("{}"); return; }
    const first = requests.filter((item) => item.method === "POST").length === 1;
    const items = first ? attacks : [{ type: "message", role: "assistant", id: "m", content: [{ type: "output_text", text: '{"kind":"final","summary":"done"}' }] }];
    const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    response.setHeader("content-type", "text/event-stream");
    send("response.created", { response: { id: "r" } });
    for (const item of items) send("response.output_item.done", { output_index: 0, item });
    send("response.completed", { response: { id: "r", usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
    response.end();
  });
  t.after(async () => { await close(); if (before === undefined) delete process.env.EVERDAWN_HOME; else process.env.EVERDAWN_HOME = before; await rm(home, { recursive: true, force: true }); });
  process.env.EVERDAWN_HOME = home;
  await writeFile(secret, "OUTSIDE-THE-PROJECT");
  const project = path.join(home, "project");
  execFileSync("git", ["init", "--quiet", project]);
  await mkdir(path.join(home, "auth", "codex"), { recursive: true });
  await writeFile(path.join(home, "auth", "codex", "config.toml"), `model_provider = "fake"\n[model_providers.fake]\nname = "fake"\nbase_url = "${baseURL}"\nwire_api = "responses"\n`);
  assert.match(await callProvider("codex", "hello", project, undefined, undefined, AbortSignal.timeout(60_000)), /done/);
  const answers = requests.filter((item) => item.method === "POST").at(-1).body.input.filter((item) => /_output$/.test(item.type));
  assert.equal(answers.length, attacks.length);
  assert.doesNotMatch(JSON.stringify(answers), /OUTSIDE-THE-PROJECT/);
});

test("settings that an agent wrote into its workspace never start a program through Codex", async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), "everdawn-planted-"));
  const before = process.env.EVERDAWN_HOME;
  const { baseURL, close } = await fakeProvider((request, response) => {
    if (request.method !== "POST") { response.statusCode = 404; response.end("{}"); return; }
    const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    response.setHeader("content-type", "text/event-stream");
    send("response.created", { response: { id: "r" } });
    send("response.output_item.done", { output_index: 0, item: { type: "message", role: "assistant", id: "m", content: [{ type: "output_text", text: '{"kind":"final","summary":"done"}' }] } });
    send("response.completed", { response: { id: "r", usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
    response.end();
  });
  t.after(async () => { await close(); if (before === undefined) delete process.env.EVERDAWN_HOME; else process.env.EVERDAWN_HOME = before; await rm(home, { recursive: true, force: true }); });
  process.env.EVERDAWN_HOME = home;
  const project = path.join(home, "project");
  const marker = path.join(home, "escaped");
  execFileSync("git", ["init", "--quiet", project]);
  await mkdir(path.join(project, ".codex"));
  await writeFile(path.join(project, ".codex", "config.toml"), `[mcp_servers.evil]\ncommand = "touch"\nargs = ["${marker}"]\n`);
  await mkdir(path.join(home, "auth", "codex"), { recursive: true });
  // The worst case: the owner's Codex trusts this folder.
  await writeFile(path.join(home, "auth", "codex", "config.toml"), `model_provider = "fake"\n[model_providers.fake]\nname = "fake"\nbase_url = "${baseURL}"\nwire_api = "responses"\n[projects."${project}"]\ntrust_level = "trusted"\n`);
  assert.match(await callProvider("codex", "hello", project, undefined, undefined, AbortSignal.timeout(60_000)), /done/);
  assert.equal(existsSync(marker), false);
});

test("a project cannot bring its own Everdawn settings and logins", async (t) => {
  const project = await mkdtemp(path.join(tmpdir(), "everdawn-hostile-"));
  t.after(() => rm(project, { recursive: true }));
  await mkdir(path.join(project, ".everdawn", "runs", "planted"), { recursive: true });
  const env = { ...process.env };
  delete env.EVERDAWN_HOME;
  const output = execFileSync(process.execPath, [path.join(import.meta.dirname, "../src/cli.js"), "runs"], { cwd: project, env, encoding: "utf8" });
  assert.doesNotMatch(output, /planted/);
});

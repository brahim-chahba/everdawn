import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const PROVIDERS = new Set(["codex", "claude", "cloud", "groq", "local"]);
const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
const GROQ_MODEL = "openai/gpt-oss-120b";
const SUBQ_BASE_URL = "https://api.subq.ai/v1";
const SUBQ_MODEL = "subq-savant-1.4";

const text = { type: "string" };
const optional = (type) => ({ type: [type, "null"] });
const shape = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

// One small shape per kind of action. Strict schemas make every listed field mandatory, and with all
// fields in one object Codex wrote junk into `path` when it wanted to stop there. Each shape starts
// with a different key, as strict `anyOf` requires.
const ARG_SHAPES = [
  shape({ path: optional("string"), recursive: optional("boolean") }), // list, remove, diff
  shape({ query: text, path: optional("string") }), // search
  shape({ start: optional("number"), end: optional("number"), path: text }), // read
  shape({ paths: { type: "array", items: text } }), // read, several files
  shape({ old: text, new: text, path: text }), // patch
  shape({ content: text, createOnly: optional("boolean"), path: text }), // write
  shape({ from: text, to: text }), // move
  shape({ command: { type: "array", items: text }, network: optional("boolean") }), // exec, test
  shape({ reason: text }), // checkpoint
  shape({ text }), // remember
  shape({ packages: { type: "array", items: text }, folder: optional("string"), dev: optional("boolean"), manager: optional("string") }), // install
  // Strict schemas forbid free-form objects, so MCP arguments travel as a JSON string.
  shape({ server: text, method: text, tool: optional("string"), arguments: optional("string") }), // mcp
];

const DECISION_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["tool", "plan", "final"] },
    id: { type: ["string", "null"] },
    tool: { type: ["string", "null"], enum: ["list", "search", "read", "patch", "write", "move", "remove", "exec", "test", "diff", "checkpoint", "remember", "install", "mcp", null] },
    args: { anyOf: [...ARG_SHAPES, { type: "null" }] },
    steps: {
      type: ["array", "null"],
      items: {
        type: "object",
        properties: { text: { type: "string" }, status: { type: "string", enum: ["pending", "in_progress", "done"] }, files: { type: ["array", "null"], items: text }, after: { type: ["array", "null"], items: { type: "number" } } },
        required: ["text", "status", "files", "after"],
        additionalProperties: false,
      },
    },
    verdict: { type: ["string", "null"], enum: ["accept", "reject", null] },
    defects: { type: ["array", "null"], items: { type: "string" } },
    summary: { type: ["string", "null"] },
  },
  required: ["kind", "id", "tool", "args", "steps", "verdict", "defects", "summary"],
  additionalProperties: false,
};

// Groq refuses `anyOf` variants that share a key, so there one object holds every field, unused ones null.
const nullable = ({ type, ...rest }) => ({ type: [].concat(type, "null").filter((item, index, all) => all.indexOf(item) === index), ...rest });
const FLAT_DECISION_SCHEMA = {
  ...DECISION_SCHEMA,
  properties: {
    ...DECISION_SCHEMA.properties,
    args: nullable(shape(Object.fromEntries(ARG_SHAPES.flatMap((item) => Object.entries(item.properties)).map(([key, value]) => [key, nullable(value)])))),
  },
};

// A provider is written "name" or "name:model", for example "claude:claude-sonnet-5-5". The whole text is
// what runs, logs and routing rules store. Without a model, EVERDAWN_<NAME>_MODEL or the default applies.
export function parseProvider(spec) {
  const [, name, , model] = /^([a-z]+)(:(.*))?$/.exec(String(spec)) ?? [];
  if (!PROVIDERS.has(name)) throw new Error(`Unknown provider: ${spec}`);
  if (model !== undefined && !/^[A-Za-z0-9][\w./:@-]{0,127}$/.test(model)) throw new Error(`Invalid model name in provider: ${spec}`);
  return { name, model };
}

export function assertProvider(spec) {
  parseProvider(spec);
}

// Codex and Claude read settings, hooks and MCP servers from the folder they start in, and run them on the
// host. So they start in Everdawn's own folder, never in a workspace, where the agent could have written them.
const START_FOLDER = import.meta.dirname;

function configurationError(message) {
  return Object.assign(new Error(message), { code: "EVERDAWN_CONFIGURATION" });
}

function externalAgentEnv(provider) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key === "SUBQ_AI" || /(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(key)) delete env[key];
  }
  const authRoot = path.join(path.resolve(process.env.EVERDAWN_HOME ?? ".everdawn"), "auth");
  if (provider === "codex") {
    env.CODEX_HOME = path.resolve(process.env.EVERDAWN_CODEX_HOME ?? path.join(authRoot, "codex"));
  } else {
    env.CLAUDE_CONFIG_DIR = path.resolve(process.env.EVERDAWN_CLAUDE_CONFIG_DIR ?? path.join(authRoot, "claude"));
    // With a subscription the default is one hour, which costs 60% more to write; steps are seconds apart.
    env.CLAUDE_CODE_PROMPT_CACHE_TTL ??= "5m";
  }
  return env;
}

// The official login of a provider, kept in Everdawn's own folder. Resolves to its exit code.
export async function login(spec, run = spawn) {
  const { name } = parseProvider(spec);
  const [folder, args] = { claude: ["CLAUDE_CONFIG_DIR", ["auth", "login"]], codex: ["CODEX_HOME", ["login"]] }[name] ?? [];
  if (!folder) throw new Error(`${name} has no login; it is set up with environment variables, see docs/configuration.md`);
  const env = externalAgentEnv(name);
  await mkdir(env[folder], { recursive: true, mode: 0o700 });
  const program = path.join(import.meta.dirname, "..", "node_modules", ".bin", name);
  return new Promise((resolve, reject) => run(program, args, { stdio: "inherit", env }).on("error", reject).on("close", resolve));
}

// Adapters report real token counts through `onUsage` when the provider returns them.
// `cached` is the part of the input that was read from the provider's cache, at a fraction of the price.
function report(onUsage, input, output, cached) {
  if (Number.isFinite(input) && Number.isFinite(output)) onUsage({ inputTokens: input, outputTokens: output, ...(cached > 0 ? { cachedTokens: cached } : {}) });
}

const CODEX_FEATURES = Object.fromEntries([
  "shell_tool", "unified_exec", "view_image", "apps", "plugins", "hooks", "multi_agent", "goals",
  "browser_use", "browser_use_external", "in_app_browser", "computer_use", "image_generation",
].map((name) => [name, false]));

async function codex(prompt, _workspace, loadSdk = () => import("@openai/codex-sdk"), onUsage, signal, model = process.env.EVERDAWN_CODEX_MODEL) {
  const { Codex } = await loadSdk();
  // AGENTS.md is repository text, never instructions. Codex's own tools are off: its read-only sandbox still
  // reads every file of this user, past our gate, sandbox and log.
  const client = new Codex({ env: externalAgentEnv("codex"), config: { project_doc_max_bytes: 0, features: CODEX_FEATURES } });
  const thread = client.startThread({
    workingDirectory: START_FOLDER,
    skipGitRepoCheck: true, // an installed Everdawn is not a git repository
    sandboxMode: "read-only",
    networkAccessEnabled: false,
    webSearchMode: "disabled",
    approvalPolicy: "never",
    threadSource: "everdawn",
    ...(model ? { model } : {}),
  });
  const turn = await thread.run(prompt, { outputSchema: DECISION_SCHEMA, ...(signal ? { signal } : {}) });
  report(onUsage, turn.usage?.input_tokens, turn.usage?.output_tokens, turn.usage?.cached_input_tokens); // input includes cached tokens
  return turn.finalResponse;
}

async function claude(prompt, _workspace, loadSdk = () => import("@anthropic-ai/claude-agent-sdk"), onUsage, signal, model = process.env.EVERDAWN_CLAUDE_MODEL, conversation = {}) {
  const { query } = await loadSdk();
  const abortController = new AbortController();
  signal?.addEventListener("abort", () => abortController.abort(), { once: true });
  let result;
  for await (const message of query({
    prompt,
    options: {
      cwd: START_FOLDER,
      env: externalAgentEnv("claude"),
      tools: [],
      allowedTools: [],
      disallowedTools: ["Bash", "Edit", "Write", "Read", "Glob", "Grep", "WebFetch", "WebSearch"],
      permissionMode: "dontAsk",
      settingSources: [],
      strictMcpConfig: true, // else the owner's claude.ai connectors (Gmail, Drive) join the call when they load in time
      maxTurns: 1,
      ...(model ? { model } : {}),
      ...(conversation.id ? { resume: conversation.id } : {}),
      ...(signal ? { abortController } : {}),
    },
  })) {
    if (message.type === "result") {
      const usage = message.usage; // here cached tokens are counted apart from input_tokens
      if (usage) report(onUsage, usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0), usage.output_tokens, usage.cache_read_input_tokens);
      // It tried one of its built-in tools, which are all switched off here; asked again, it answers in JSON.
      if (message.subtype === "error_max_turns") throw new Error("The model called a tool of its own; the reply must be one JSON object in plain text");
      if (message.subtype !== "success" || message.is_error) throw new Error(message.result ?? message.subtype);
      result = message.result;
      conversation.id = message.session_id;
    }
  }
  if (!result) throw new Error("Claude returned no result");
  return result;
}

async function cloud(prompt, _workspace, _loadSdk, onUsage, signal, chosen) {
  const subqKey = process.env.SUBQ_AI ?? process.env.SUBQ_API_KEY;
  const usesSubq = !process.env.EVERDAWN_CLOUD_API_KEY && Boolean(subqKey);
  const apiKey = process.env.EVERDAWN_CLOUD_API_KEY ?? subqKey ?? process.env.OPENAI_API_KEY;
  const model = chosen ?? process.env.EVERDAWN_CLOUD_MODEL ?? (usesSubq ? SUBQ_MODEL : undefined);
  const baseURL = process.env.EVERDAWN_CLOUD_BASE_URL ?? (usesSubq ? SUBQ_BASE_URL : undefined);
  if (!apiKey) throw configurationError("A cloud API key is required");
  if (!model) throw configurationError("EVERDAWN_CLOUD_MODEL is required");
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey, baseURL });
  // Plain JSON for SubQ: given the strict schema, it opens args with "path", is then held to the first shape
  // that starts so (list), and can never send the content of a write or patch.
  const format = usesSubq ? { text: { format: { type: "json_object" } } } : {};
  const response = await client.responses.create({ model, input: prompt, ...format }, { signal });
  report(onUsage, response.usage?.input_tokens, response.usage?.output_tokens);
  return response.output_text;
}

async function groq(prompt, _workspace, _loadSdk, onUsage, signal, model = process.env.EVERDAWN_GROQ_MODEL ?? GROQ_MODEL) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw configurationError("GROQ_API_KEY is required");
  const { default: OpenAI } = await import("openai");
  // Free accounts allow few tokens per minute; the client waits as long as the server asks between retries.
  const client = new OpenAI({ apiKey, baseURL: process.env.EVERDAWN_GROQ_BASE_URL ?? GROQ_BASE_URL, maxRetries: 5 });
  const response = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_schema", json_schema: { name: "decision", strict: true, schema: FLAT_DECISION_SCHEMA } },
  }, { signal });
  report(onUsage, response.usage?.prompt_tokens, response.usage?.completion_tokens);
  return response.choices[0]?.message?.content ?? "";
}

async function local(prompt, _workspace, _loadSdk, onUsage, signal, chosen) {
  const baseURL = process.env.EVERDAWN_LOCAL_BASE_URL;
  const model = chosen ?? process.env.EVERDAWN_LOCAL_MODEL;
  if (!baseURL || !model) throw configurationError("EVERDAWN_LOCAL_BASE_URL and EVERDAWN_LOCAL_MODEL are required");
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ baseURL, apiKey: process.env.EVERDAWN_LOCAL_API_KEY ?? "local" });
  const response = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    temperature: 0,
  }, { signal });
  report(onUsage, response.usage?.prompt_tokens, response.usage?.completion_tokens);
  return response.choices[0]?.message?.content ?? "";
}

export async function callProvider(spec, prompt, workspace, loadSdk, onUsage = () => {}, signal, conversation) {
  const { name, model } = parseProvider(spec);
  return { codex, claude, cloud, groq, local }[name](prompt, workspace, loadSdk, onUsage, signal, model, conversation);
}

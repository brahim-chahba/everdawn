import path from "node:path";

const PROVIDERS = new Set(["codex", "claude", "cloud", "local"]);
const SUBQ_BASE_URL = "https://api.subq.ai/v1";
const SUBQ_MODEL = "subq-savant-1.4";

const ARG_PROPERTIES = {
  path: { type: ["string", "null"] },
  query: { type: ["string", "null"] },
  start: { type: ["number", "null"] },
  end: { type: ["number", "null"] },
  old: { type: ["string", "null"] },
  new: { type: ["string", "null"] },
  content: { type: ["string", "null"] },
  createOnly: { type: ["boolean", "null"] },
  from: { type: ["string", "null"] },
  to: { type: ["string", "null"] },
  recursive: { type: ["boolean", "null"] },
  command: { type: ["array", "null"], items: { type: "string" } },
  network: { type: ["boolean", "null"] },
  reason: { type: ["string", "null"] },
  limit: { type: ["number", "null"] },
};

const DECISION_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["tool", "final"] },
    id: { type: ["string", "null"] },
    tool: { type: ["string", "null"], enum: ["list", "search", "read", "patch", "write", "move", "remove", "exec", "test", "diff", "checkpoint", null] },
    args: {
      type: ["object", "null"],
      properties: ARG_PROPERTIES,
      required: Object.keys(ARG_PROPERTIES),
      additionalProperties: false,
    },
    summary: { type: ["string", "null"] },
  },
  required: ["kind", "id", "tool", "args", "summary"],
  additionalProperties: false,
};

export function assertProvider(name) {
  if (!PROVIDERS.has(name)) throw new Error(`Unknown provider: ${name}`);
}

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
  }
  return env;
}

async function codex(prompt, workspace, loadSdk = () => import("@openai/codex-sdk")) {
  const { Codex } = await loadSdk();
  const client = new Codex({ env: externalAgentEnv("codex") });
  const thread = client.startThread({
    workingDirectory: workspace,
    sandboxMode: "read-only",
    networkAccessEnabled: false,
    webSearchMode: "disabled",
    approvalPolicy: "never",
    threadSource: "everdawn",
  });
  return (await thread.run(prompt, { outputSchema: DECISION_SCHEMA })).finalResponse;
}

async function claude(prompt, workspace, loadSdk = () => import("@anthropic-ai/claude-agent-sdk")) {
  const { query } = await loadSdk();
  let result;
  for await (const message of query({
    prompt,
    options: {
      cwd: workspace,
      env: externalAgentEnv("claude"),
      tools: [],
      allowedTools: [],
      disallowedTools: ["Bash", "Edit", "Write", "Read", "Glob", "Grep", "WebFetch", "WebSearch"],
      permissionMode: "dontAsk",
      settingSources: [],
      maxTurns: 1,
    },
  })) {
    if (message.type === "result") {
      if (message.subtype !== "success" || message.is_error) throw new Error(message.result ?? message.subtype);
      result = message.result;
    }
  }
  if (!result) throw new Error("Claude returned no result");
  return result;
}

async function cloud(prompt) {
  const subqKey = process.env.SUBQ_AI ?? process.env.SUBQ_API_KEY;
  const usesSubq = !process.env.EVERDAWN_CLOUD_API_KEY && Boolean(subqKey);
  const apiKey = process.env.EVERDAWN_CLOUD_API_KEY ?? subqKey ?? process.env.OPENAI_API_KEY;
  const model = process.env.EVERDAWN_CLOUD_MODEL ?? (usesSubq ? SUBQ_MODEL : undefined);
  const baseURL = process.env.EVERDAWN_CLOUD_BASE_URL ?? (usesSubq ? SUBQ_BASE_URL : undefined);
  if (!apiKey) throw configurationError("A cloud API key is required");
  if (!model) throw configurationError("EVERDAWN_CLOUD_MODEL is required");
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey, baseURL });
  const response = await client.responses.create({ model, input: prompt });
  return response.output_text;
}

async function local(prompt) {
  const baseURL = process.env.EVERDAWN_LOCAL_BASE_URL;
  const model = process.env.EVERDAWN_LOCAL_MODEL;
  if (!baseURL || !model) throw configurationError("EVERDAWN_LOCAL_BASE_URL and EVERDAWN_LOCAL_MODEL are required");
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ baseURL, apiKey: process.env.EVERDAWN_LOCAL_API_KEY ?? "local" });
  const response = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    temperature: 0,
  });
  return response.choices[0]?.message?.content ?? "";
}

export async function callProvider(name, prompt, workspace, loadSdk) {
  assertProvider(name);
  return { codex, claude, cloud, local }[name](prompt, workspace, loadSdk);
}

const PROVIDERS = new Set(["codex", "claude", "cloud", "local"]);

const DECISION_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["tool", "final"] },
    id: { type: "string" },
    tool: { type: "string", enum: ["list", "search", "read", "patch", "write", "move", "remove", "exec", "test", "diff", "checkpoint"] },
    args: { type: "object", additionalProperties: true },
    summary: { type: "string" },
  },
  required: ["kind"],
  additionalProperties: false,
};

export function assertProvider(name) {
  if (!PROVIDERS.has(name)) throw new Error(`Unknown provider: ${name}`);
}

async function codex(prompt, workspace) {
  const { Codex } = await import("@openai/codex-sdk");
  const client = new Codex();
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

async function claude(prompt, workspace) {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  let result;
  for await (const message of query({
    prompt,
    options: {
      cwd: workspace,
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
  const { default: OpenAI } = await import("openai");
  const model = process.env.EVERDAWN_CLOUD_MODEL;
  if (!model) throw new Error("EVERDAWN_CLOUD_MODEL is required");
  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    baseURL: process.env.EVERDAWN_CLOUD_BASE_URL,
  });
  const response = await client.responses.create({ model, input: prompt });
  return response.output_text;
}

async function local(prompt) {
  const { default: OpenAI } = await import("openai");
  const baseURL = process.env.EVERDAWN_LOCAL_BASE_URL;
  const model = process.env.EVERDAWN_LOCAL_MODEL;
  if (!baseURL || !model) throw new Error("EVERDAWN_LOCAL_BASE_URL and EVERDAWN_LOCAL_MODEL are required");
  const client = new OpenAI({ baseURL, apiKey: process.env.EVERDAWN_LOCAL_API_KEY ?? "local" });
  const response = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    temperature: 0,
  });
  return response.choices[0]?.message?.content ?? "";
}

export async function callProvider(name, prompt, workspace) {
  assertProvider(name);
  return { codex, claude, cloud, local }[name](prompt, workspace);
}

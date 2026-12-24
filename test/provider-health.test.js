import assert from "node:assert/strict";
import test from "node:test";
import { checkProviderHealth, classifyProviderFailure } from "../src/provider-health.js";

test("provider failures are normalized into stable categories", () => {
  assert.equal(classifyProviderFailure(Object.assign(new Error("missing local model"), { code: "EVERDAWN_CONFIGURATION" })), "configuration");
  assert.equal(classifyProviderFailure(Object.assign(new Error("unauthorized"), { status: 401 })), "logged-out");
  assert.equal(classifyProviderFailure(Object.assign(new Error("usage limit reached"), { status: 429 })), "quota");
  const limited = (wait) => classifyProviderFailure(Object.assign(new Error(`429 Rate limit reached. Please try again in ${wait}. See the docs`), { status: 429 }));
  assert.deepEqual(["5s", "750ms", "7.66s", "1m0s", "12m50.688s", "2h"].map(limited), ["busy", "busy", "busy", "busy", "quota", "quota"]);
  assert.equal(classifyProviderFailure(Object.assign(new Error("fetch failed"), { code: "ECONNREFUSED" })), "network");
  assert.equal(classifyProviderFailure(Object.assign(new Error("The model `x` does not exist"), { status: 404 })), "configuration");
  assert.equal(classifyProviderFailure(new Error("Connection error.")), "network"); // the OpenAI client's wording
  assert.equal(classifyProviderFailure(Object.assign(new Error("400 Tool choice is none, but model called a tool"), { status: 400 })), "invalid-response");
  assert.equal(classifyProviderFailure(new SyntaxError("bad JSON")), "invalid-response");
  assert.equal(classifyProviderFailure(new Error("service unavailable")), "provider");
});

test("authenticated health check validates a final JSON decision", async () => {
  let received;
  const result = await checkProviderHealth("claude", "/workspace", {
    providerCall: async (...args) => {
      received = args;
      return '{"kind":"final","summary":"healthy"}';
    },
  });

  assert.equal(received[0], "claude");
  assert.match(received[1], /authenticated health check/);
  assert.equal(received[2], "/workspace");
  assert.deepEqual({ provider: result.provider, ok: result.ok, category: result.category }, {
    provider: "claude",
    ok: true,
    category: "healthy",
  });
  assert.ok(Number.isInteger(result.elapsedMs));
});

test("health check reports invalid responses without throwing", async () => {
  const result = await checkProviderHealth("cloud", "/workspace", {
    providerCall: async () => "not JSON",
  });

  assert.equal(result.ok, false);
  assert.equal(result.category, "invalid-response");
  assert.match(result.message, /JSON decision/);
});

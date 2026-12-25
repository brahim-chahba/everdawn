import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.js";
import { createStore } from "../src/store.js";

const start = () => createApp(createStore(), { today: () => "2026-12-25" });
const loginAs = (handle, email, password) => {
  const answer = handle({ method: "POST", url: "/api/login", body: { email, password } });
  assert.equal(answer.status, 200);
  return { cookie: answer.headers["set-cookie"].split(";")[0] };
};

test("a user logs in and sees the projects of the own company", () => {
  const handle = start();
  const headers = loginAs(handle, "anna@atlas.example", "tide-4417");
  const answer = handle({ url: "/api/projects?q=Website", headers });
  assert.equal(answer.status, 200);
  assert.deepEqual(JSON.parse(answer.body).map((project) => project.name), ["Website relaunch"]);
});

test("without a session there is nothing to see", () => {
  const handle = start();
  assert.equal(handle({ url: "/api/projects" }).status, 401);
  assert.equal(handle({ method: "POST", url: "/api/login", body: { email: "anna@atlas.example", password: "wrong" } }).status, 401);
});

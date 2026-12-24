const assert = require("node:assert");
const { createStore } = require("../src/store.js");

const store = createStore({
  teams: { key: "id", fields: { id: { type: "number" }, name: { type: "string" } } },
  users: { key: "id", fields: { id: { type: "number" }, email: { type: "string", unique: true }, team: { type: "number", optional: true, ref: "teams" } } },
});
store.insert("teams", { id: 1, name: "red" });
store.insert("users", { id: 1, email: "a@x", team: 1 });
assert.throws(() => store.insert("users", { id: 2, email: "a@x" }), { code: "DUPLICATE" });
assert.throws(() => store.remove("teams", 1), { code: "IN_USE" });
assert.equal(store.update("users", 1, { email: "b@x" }).email, "b@x");
assert.deepEqual(store.find("users", { where: { team: 1 } }).map((user) => user.id), [1]);
assert.throws(() => store.transaction(() => { store.remove("users", 1); throw new Error("stop"); }), /stop/);
assert.equal(store.get("users", 1).email, "b@x");

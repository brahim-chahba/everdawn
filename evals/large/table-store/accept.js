const { createStore } = require("./src/store.js");
const code = (expected) => (error) => { assert.equal(error.code, expected); return true; };
const num = { type: "number" }; const maybe = { type: "number", optional: true };
const schema = () => ({
  teams: { key: "id", fields: { id: num, name: { type: "string" }, lead: { ...maybe, ref: "users", onDelete: "clear" } } },
  users: { key: "id", fields: { id: num, email: { type: "string", unique: true, optional: true }, team: { ...maybe, ref: "teams", onDelete: "cascade" }, age: { type: "number", optional: true, default: 18 }, tags: { type: "list", default: [] } } },
  badges: { key: "code", fields: { code: { type: "string" }, user: { ...maybe, ref: "users" }, team: { ...maybe, ref: "teams", onDelete: "cascade" } } },
});
let store = createStore(schema()); const ids = (query, table = "users") => store.find(table, query).map((row) => row.id);
// records
const user = store.insert("users", { id: 1 }); assert.deepEqual(user, { id: 1, email: null, team: null, age: 18, tags: [] });
store.insert("users", { id: 2, age: null, tags: [{ a: 1 }] }); assert.equal(store.get("users", 2).age, null);
user.tags.push("x"); assert.deepEqual(store.get("users", 1).tags, []); assert.deepEqual(store.insert("users", { id: 3 }).tags, []);
store.get("users", 2).tags[0].a = 9; store.find("users")[1].tags[0].a = 9; assert.deepEqual(store.get("users", 2).tags, [{ a: 1 }]);
const list = ["in"]; store.update("users", 3, { tags: list }); list.push("late"); assert.deepEqual(store.get("users", 3).tags, ["in"]);
for (const [record, expected] of [[{ id: NaN }, "TYPE"], [{ id: 4, age: Infinity }, "TYPE"], [{ id: "4" }, "TYPE"], [{ id: 4, tags: {} }, "TYPE"], [{ id: 4, tags: null }, "MISSING"], [{}, "MISSING"], [{ id: 4, nick: 1 }, "UNKNOWN_FIELD"], [{ id: 1 }, "DUPLICATE"], [{ id: 4, team: 7 }, "BAD_REF"]]) assert.throws(() => store.insert("users", record), code(expected), JSON.stringify(record));
assert.equal(store.get("users", 4), null); assert.throws(() => store.insert("users", { id: 4, toString: 1 }), code("UNKNOWN_FIELD"));
assert.throws(() => store.update("users", 1, { id: 5 }), code("KEY_CHANGE")); assert.equal(store.update("users", 1, { id: 1, age: 20 }).age, 20); assert.throws(() => store.update("users", 9, {}), code("NOT_FOUND")); assert.throws(() => store.update("users", "1", {}), code("NOT_FOUND")); assert.throws(() => store.update("users", 1, { nick: 2 }), code("UNKNOWN_FIELD")); assert.throws(() => store.update("users", 1, { age: "x" }), code("TYPE")); assert.throws(() => store.update("users", 1, { team: 99 }), code("BAD_REF")); assert.equal(store.get("users", 1).team, null); assert.throws(() => store.update("users", 1, { tags: null }), code("MISSING"));
store.update("users", 1, { age: null }); assert.equal(store.update("users", 1, { tags: ["k"] }).age, null); assert.equal(store.get("users", "1"), null);
for (const call of [() => store.get("nope", 1), () => store.find("nope"), () => store.insert("nope", {}), () => store.update("nope", 1, {}), () => store.remove("nope", 1)]) assert.throws(call, code("NO_TABLE"));
// unique
store.update("users", 1, { email: "a" }); assert.throws(() => store.insert("users", { id: 4, email: "a" }), code("DUPLICATE")); assert.throws(() => store.update("users", 2, { email: "a" }), code("DUPLICATE")); store.update("users", 1, { email: "a", age: 3 });
// queries
store = createStore(schema()); [[5, 30], [2, null], [9, 30], [1, 10], [7, null]].forEach(([id, age]) => store.insert("users", { id, age }));
store.update("users", 5, { tags: ["moved?"] }); assert.deepEqual(ids(), [5, 2, 9, 1, 7]);
assert.deepEqual(ids({ sort: "age" }), [1, 5, 9, 2, 7]); assert.deepEqual(ids({ sort: "-age" }), [5, 9, 1, 2, 7]); assert.deepEqual(ids({ sort: ["-age", "-id"] }), [9, 5, 1, 7, 2]);
assert.deepEqual(ids({ where: { age: { lt: 20 } } }), [1]); assert.deepEqual(ids({ where: { age: { gte: 0 } } }), [5, 9, 1]); assert.deepEqual(ids({ where: { age: { lte: 10 } } }), [1]); assert.deepEqual(ids({ where: { age: { gt: -1, lt: 30 } } }), [1]); assert.deepEqual(ids({ where: { age: null } }), [2, 7]); assert.deepEqual(ids({ where: { age: { not: 30 } } }), [2, 1, 7]); assert.deepEqual(ids({ where: { age: { not: null } } }), [5, 9, 1]); assert.deepEqual(ids({ where: { age: { in: [10, null] }, id: { gt: 1 } } }), [2, 7]);
assert.deepEqual(ids({ limit: 0 }), []); assert.deepEqual(ids({ offset: 1, limit: 2 }), [2, 9]); assert.deepEqual(ids({ offset: 4 }), [7]);
// removal
store = createStore(schema()); store.insert("teams", { id: 1, name: "t" }); store.insert("users", { id: 1, team: 1 }); store.insert("users", { id: 2, team: 1 }); store.update("teams", 1, { lead: 1 }); store.insert("badges", { code: "b", user: 2 });
assert.throws(() => store.remove("teams", 1), code("IN_USE")); assert.deepEqual(ids(), [1, 2]); assert.equal(store.get("teams", 1).lead, 1);
store.update("badges", "b", { team: 1 }); assert.equal(store.remove("teams", 1), true); assert.deepEqual([ids(), ids({}, "teams"), store.find("badges").length], [[], [], 0]); assert.equal(store.remove("teams", 1), false);
store.insert("users", { id: 4 }); store.insert("teams", { id: 2, name: "u", lead: 4 }); store.remove("users", 4); assert.equal(store.get("teams", 2).lead, null);
// transactions and events
store = createStore(schema()); const seen = []; const second = []; store.on((change) => second.push(structuredClone(change))); const off = store.on((change) => { seen.push([change.type, change.table, change.key]); change.after && (change.after.tags = "broken"); throw new Error("listener"); });
store.insert("users", { id: 1 }); assert.deepEqual(seen, [["insert", "users", 1]]); assert.deepEqual(second[0], { type: "insert", table: "users", key: 1, before: null, after: { id: 1, email: null, team: null, age: 18, tags: [] } }); assert.deepEqual(store.get("users", 1).tags, []);
store.update("users", 1, { age: 18 }); store.update("users", 1, { tags: [] }); assert.equal(seen.length, 1);
assert.equal(store.transaction(() => { store.insert("users", { id: 2 }); assert.equal(seen.length, 1); try { store.transaction(() => { store.insert("users", { id: 3 }); store.update("users", 1, { age: 1 }); throw new Error("inner"); }); } catch {} assert.deepEqual(ids(), [1, 2]); assert.equal(store.get("users", 1).age, 18); store.update("users", 2, { age: 5 }); return "ok"; }), "ok");
assert.deepEqual(seen.slice(1), [["insert", "users", 2], ["update", "users", 2]]); assert.equal(second[2].before.age, 18); assert.equal(second[2].after.age, 5);
const stop = new Error("stop"); assert.throws(() => store.transaction(() => { store.remove("users", 1); store.transaction(() => store.insert("users", { id: 8 })); throw stop; }), (error) => error === stop); assert.deepEqual(ids(), [1, 2]); assert.equal(seen.length, 3); assert.throws(() => store.insert("users", { id: 1 })); assert.equal(seen.length, 3);
off(); store.remove("users", 1); assert.equal(seen.length, 3); assert.deepEqual([second.at(-1).type, second.at(-1).before.id, second.at(-1).after], ["remove", 1, null]);
require("node:child_process").execFileSync(process.execPath, ["test/store.test.js"], { stdio: "ignore" });

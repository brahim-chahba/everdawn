const test = require("node:test");
const assert = require("node:assert/strict");
const { sync } = require("../src/sync.js");

test("a change of the server reaches the device", () => {
  const base = { title: "Home", notes: [] };
  assert.deepEqual(sync(base, { document: { title: "Home", notes: [] }, revision: 3 }, { document: { title: "House", notes: [] }, revision: 5 }), { document: { title: "House", notes: [] }, revision: 6, conflicts: 0 });
});

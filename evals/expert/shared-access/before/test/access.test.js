const test = require("node:test");
const assert = require("node:assert/strict");
const { createAccess } = require("../src/index.js");

test("a team can open its folder", () => {
  const access = createAccess({ now: () => 0 });
  access.addMember("team", "user:ann");
  assert.equal(access.grant({ to: "group:team", effect: "allow", action: "*", path: "/team/**" }), 1);
  assert.equal(access.can("ann", "write", "/team/plan"), true);
  assert.equal(access.can("bob", "read", "/team/plan"), false);
  assert.deepEqual(access.log(), [{ user: "bob", action: "read", path: "/team/plan", time: 0 }]);
});

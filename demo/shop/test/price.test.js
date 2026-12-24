const test = require("node:test");
const assert = require("node:assert/strict");
const { total } = require("../src/price.js");

test("adds up the items", () => assert.equal(total([{ price: 250, quantity: 2 }, { price: 100, quantity: 1 }]), 600));
test("applies a coupon", () => assert.equal(total([{ price: 1000, quantity: 1 }], { percent: 20, until: "2030-01-31" }, "2030-01-01"), 800));

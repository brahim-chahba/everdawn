const test = require("node:test");
const assert = require("node:assert/strict");
const { invoice } = require("../src/invoice.js");
const { refund } = require("../src/refund.js");
const { receipt } = require("../src/receipt.js");

const shop = { goods: { tea: { price: 450, tax: 7 } }, vouchers: {}, shipping: { price: 490 } };

test("a simple order", () => {
  const made = invoice({ lines: [{ id: "1", sku: "tea", quantity: 2 }] }, shop);
  assert.deepEqual(receipt(made), ["2 x tea 9.00", "shipping 4.90", "total 13.90"]);
  assert.deepEqual(refund(made, [], [{ id: "1", quantity: 1 }]).lines, [{ id: "1", quantity: 1, amount: 450 }]);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSheet } = require("../src/sheet.js");
const { report } = require("../src/report.js");

test("a sheet adds up its cells", () => {
  const sheet = createSheet();
  sheet.set("A1", "2");
  sheet.set("A2", "3");
  sheet.set("A3", "=SUM(A1:A2)*2");
  assert.equal(report(sheet, "A", 3), "2\n3\n10");
});

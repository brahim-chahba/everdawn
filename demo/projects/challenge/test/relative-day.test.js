import assert from "node:assert/strict";
import test from "node:test";
import { relativeDay } from "../src/relative-day.js";

test("days in words", () => {
  assert.equal(relativeDay("2026-12-25", "2026-12-25"), "today");
  assert.equal(relativeDay("2026-12-28", "2026-12-25"), "in 3 days");
  assert.equal(relativeDay("2026-12-20", "2026-12-25"), "5 days ago");
});

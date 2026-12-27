const test = require("node:test");
const assert = require("node:assert/strict");
const { agenda } = require("../src/agenda.js");

test("events are listed in order", () => {
  const events = [{ title: "b", start: "2026-01-01T10:00", zone: "UTC", minutes: 30, repeat: { every: "day", count: 2 } }, { title: "a", start: "2026-01-01T09:00", zone: "UTC", minutes: 30 }];
  assert.deepEqual(agenda(events, "2026-01-01T00:00:00.000Z", "2026-01-09T00:00:00.000Z"), ["2026-01-01T09:00:00.000Z a", "2026-01-01T10:00:00.000Z b", "2026-01-02T10:00:00.000Z b"]);
});

const assert = require("node:assert");
const { createCalendar, dueAt } = require("../src/index.js");
const { officeDeadline } = require("../src/legacy.js");

const calendar = createCalendar({ hours: { mon: ["09:00-12:00", "13:00-17:00"], tue: ["09:00-17:00"] } });
assert.equal(calendar.isOpen("2026-03-02T12:00"), false);
assert.equal(calendar.add("2026-03-02T11:30", 60), "2026-03-02T13:30");
assert.equal(dueAt({ opened: "2026-03-02T16:30", priority: "high" }, { calendar, targets: { high: 60 } }), "2026-03-03T09:30");
assert.equal(officeDeadline("2026-03-06T16:00", 60), "2026-03-06T17:00");

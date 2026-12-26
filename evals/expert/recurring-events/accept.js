const { occurrences } = require("./src/recur.js"); const { agenda } = require("./src/agenda.js");
const all = ["2000-01-01T00:00:00.000Z", "2030-01-01T00:00:00.000Z"]; const base = { start: "2026-03-01T09:30", zone: "UTC", minutes: 45 };
const dates = (repeat, start = "2026-03-01T09:30", more = {}, window = all) => occurrences({ ...base, start, repeat, ...more }, ...window).map((item) => item.date);
const starts = (event, window = all) => occurrences({ ...base, ...event }, ...window).map((item) => item.start.replace(":00.000Z", ""));
assert.deepEqual(occurrences(base, ...all), [{ date: "2026-03-01", start: "2026-03-01T09:30:00.000Z", end: "2026-03-01T10:15:00.000Z" }]);
// rule
assert.deepEqual(dates({ every: "day", interval: 3, count: 3 }), ["2026-03-01", "2026-03-04", "2026-03-07"]); assert.deepEqual(dates({ every: "day", until: "2026-03-03" }), ["2026-03-01", "2026-03-02", "2026-03-03"]);
assert.deepEqual(dates({ every: "day", until: "2026-03-03", count: 2 }).length, 2); assert.deepEqual(dates({ every: "day", until: "2026-03-02", count: 5 }).length, 2); assert.deepEqual(dates({ every: "day", until: "2026-02-01" }), []);
assert.deepEqual(dates({ every: "week", count: 2 }), ["2026-03-01", "2026-03-08"]); assert.deepEqual(dates({ every: "week", interval: 2, weekdays: ["MO", "SU"], count: 4 }), ["2026-03-01", "2026-03-09", "2026-03-15", "2026-03-23"]);
assert.deepEqual(dates({ every: "week", interval: 2, weekdays: ["TH", "MO"], count: 4 }, "2026-03-04T09:30"), ["2026-03-05", "2026-03-16", "2026-03-19", "2026-03-30"]);
assert.deepEqual(dates({ every: "month", count: 4 }, "2026-01-31T09:30"), ["2026-01-31", "2026-03-31", "2026-05-31", "2026-07-31"]); assert.deepEqual(dates({ every: "month", interval: 3, count: 2 }, "2026-11-30T09:30"), ["2026-11-30", "2027-05-30"]); assert.deepEqual(dates({ every: "month", interval: 12, count: 2 }, "2024-02-29T09:30"), ["2024-02-29", "2028-02-29"]);
// skip and moved
assert.deepEqual(dates({ every: "day", count: 3 }, undefined, { skip: ["2026-03-02", "2026-03-09"] }), ["2026-03-01", "2026-03-03"]);
assert.deepEqual(occurrences({ ...base, repeat: { every: "day", count: 3 }, moved: { "2026-03-01": "2026-03-02T20:00", "2026-03-02": "2026-03-02T01:00", "2026-03-03": "2026-03-09T00:00", "2026-04-01": "2026-03-01T00:00" }, skip: ["2026-03-03"] }, ...all).map((item) => [item.date, item.start.slice(0, 13)]), [["2026-03-02", "2026-03-02T01"], ["2026-03-01", "2026-03-02T20"]]);
assert.deepEqual(dates({ every: "day" }, undefined, { moved: { "2026-06-01": "2026-03-02T12:00", "2026-03-02": "2026-07-01T12:00" } }, ["2026-03-02T00:00:00.000Z", "2026-03-03T00:00:00.000Z"]), ["2026-06-01"]);
assert.deepEqual(dates({ every: "day" }, undefined, { moved: { "2026-03-02": "2026-07-01T09:30" } }, ["2026-07-01T00:00:00.000Z", "2026-07-02T00:00:00.000Z"]), ["2026-03-02", "2026-07-01"]);
assert.deepEqual(dates({ every: "day", count: 5 }, undefined, { moved: { "2026-06-01": "2026-03-02T12:00" } }, ["2026-03-02T00:00:00.000Z", "2026-03-03T00:00:00.000Z"]), ["2026-03-02"]);
assert.deepEqual(starts({ moved: { "2026-03-01": "2026-03-05T10:00" } }), ["2026-03-05T10:00"]); assert.deepEqual(occurrences({ ...base, skip: ["2026-03-01"] }, ...all), []);
// time
const berlin = { zone: "Europe/Berlin", repeat: { every: "week", count: 3 } };
assert.deepEqual(starts({ ...berlin, start: "2026-03-23T09:30" }), ["2026-03-23T08:30", "2026-03-30T07:30", "2026-04-06T07:30"]); assert.deepEqual(starts({ ...berlin, start: "2026-10-19T09:30" }), ["2026-10-19T07:30", "2026-10-26T08:30", "2026-11-02T08:30"]);
assert.deepEqual(starts({ zone: "Europe/Berlin", start: "2026-03-28T02:30", repeat: { every: "day", count: 3 } }), ["2026-03-28T01:30", "2026-03-29T01:30", "2026-03-30T00:30"]); assert.deepEqual(starts({ zone: "Europe/Berlin", start: "2026-10-25T02:30" }), ["2026-10-25T00:30"]);
assert.deepEqual(starts({ zone: "America/New_York", start: "2026-03-08T02:15" }), ["2026-03-08T07:15"]); assert.deepEqual(starts({ zone: "America/New_York", start: "2026-11-01T01:15" }), ["2026-11-01T05:15"]); assert.deepEqual(starts({ zone: "Australia/Lord_Howe", start: "2026-10-04T02:10" }), ["2026-10-03T15:40"]);
assert.deepEqual(starts({ zone: "Asia/Kolkata", start: "2026-01-01T00:10" }), ["2025-12-31T18:40"]); assert.deepEqual(occurrences({ ...base, zone: "Europe/Berlin", start: "2026-03-29T01:30", minutes: 60 }, ...all)[0].end, "2026-03-29T01:30:00.000Z");
assert.deepEqual(occurrences({ ...base, zone: "Pacific/Auckland", start: "2026-06-02T08:00", repeat: { every: "day", until: "2026-06-03" } }, ...all).map((item) => [item.date, item.start.slice(0, 10)]), [["2026-06-02", "2026-06-01"], ["2026-06-03", "2026-06-02"]]);
// window
const day = { ...base, start: "2026-03-01T10:00", minutes: 60, repeat: { every: "day" } }; const between = (from, to, event = day) => occurrences(event, `2026-03-${from}:00.000Z`, `2026-03-${to}:00.000Z`).map((item) => item.date.slice(8)).join();
assert.equal(between("02T11:00", "03T10:00"), ""); assert.equal(between("02T10:59", "03T10:01"), "02,03"); assert.equal(between("10T10:20", "10T10:30"), "10"); assert.equal(between("10T00:00", "10T12:00", { ...day, minutes: 3 * 24 * 60 }), "07,08,09,10");
assert.equal(between("02T10:00", "03T10:00", { ...day, minutes: 0 }), "02"); assert.equal(between("02T10:01", "03T10:01", { ...day, minutes: 0 }), "03"); assert.equal(occurrences({ ...day, repeat: { every: "day", count: 5 } }, "2026-03-05T00:00:00.000Z", "2026-04-01T00:00:00.000Z").length, 1);
assert.deepEqual(occurrences({ ...day, zone: "Pacific/Kiritimati", start: "2026-03-01T01:00" }, "2026-03-04T10:30:00.000Z", "2026-03-04T11:30:00.000Z").map((item) => item.date), ["2026-03-05"]);
const before = process.cpuUsage(); const old = { ...day, zone: "Europe/Berlin", start: "1990-01-01T10:00" }; assert.equal(occurrences(old, "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z").length, 365); assert.equal(occurrences({ ...old, repeat: { every: "day", until: "2026-01-05" } }, "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z").length, 5); assert.ok(process.cpuUsage(before).user < 2e6, "too slow");
assert.deepEqual(agenda([{ ...berlin, start: "2026-03-23T09:30", minutes: 10, title: "team" }], "2026-03-29T00:00:00.000Z", "2026-04-01T00:00:00.000Z"), ["2026-03-30T07:30:00.000Z team"]);

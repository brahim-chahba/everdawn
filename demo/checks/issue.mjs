// The hidden exam for the issue demo. The agents never see this file.
import assert from "node:assert/strict";
import path from "node:path";
const load = (file) => import(path.join(process.cwd(), "src", file));
const { workedMinutes } = await load("time.js");
const { weekReport } = await load("report.js");
const { wages } = await load("wages.js");
const shift = (date, start, end, breakMinutes = 0) => ({ person: "Ines", date, start, end, breakMinutes });
const rules = {
  "22:00 to 06:00 with a 30 minute break is 450 minutes": () => assert.equal(workedMinutes(shift("2026-12-15", "22:00", "06:00", 30)), 450),
  "the hours belong to the day on which the shift started": () => { const { days } = weekReport([shift("2026-12-15", "22:00", "06:00", 30)], "2026-12-14").Ines; assert.deepEqual([days["2026-12-15"], days["2026-12-16"]], [450, 0]); },
  "also on the Sunday": () => assert.equal(weekReport([shift("2026-12-20", "20:00", "04:00")], "2026-12-14").Ines.days["2026-12-20"], 480),
  "00:00 to 24:00 is 24 hours": () => assert.equal(workedMinutes(shift("2026-12-15", "00:00", "24:00")), 1440),
  "the same start and end is 0 hours": () => assert.equal(workedMinutes(shift("2026-12-15", "09:00", "09:00")), 0),
  "a break longer than the shift raises an error": () => assert.throws(() => workedMinutes(shift("2026-12-15", "09:00", "10:00", 90)), Error),
  "day shifts and pay stay right": () => assert.equal(wages([shift("2026-12-14", "09:00", "17:30", 30)], "2026-12-14", 2_000).Ines, 16_000),
};
let failed = 0;
for (const [name, check] of Object.entries(rules)) try { check(); } catch (error) { failed += 1; console.log(`  broken: ${name}: ${error.message.split("\n")[0]}`); }
console.log(`${Object.keys(rules).length - failed} of ${Object.keys(rules).length} rules hold`);
process.exitCode = failed ? 1 : 0;

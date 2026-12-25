import assert from "node:assert/strict";
import test from "node:test";
import { weekReport } from "../src/report.js";
import { workedMinutes } from "../src/time.js";
import { wages } from "../src/wages.js";

const MONDAY = "2026-12-14";
const day = (date, start, end, breakMinutes = 0) => ({ person: "Ines", date, start, end, breakMinutes });

test("a day shift with a break", () => {
  assert.equal(workedMinutes(day(MONDAY, "09:00", "17:30", 30)), 480);
});

test("a week adds up and overtime is paid at 125%", () => {
  const entries = ["14", "15", "16", "17", "18"].map((date) => day(`2026-12-${date}`, "08:00", "17:00"));
  assert.equal(weekReport(entries, MONDAY).Ines.overtime, 300);
  assert.equal(wages(entries, MONDAY, 2_000).Ines, 92_500);
});

import { addDays, workedMinutes } from "./time.js";

const FULL_WEEK = 40 * 60;

export function weekReport(entries, monday) {
  const days = [0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(monday, offset));
  const report = {};
  for (const entry of entries.filter((item) => days.includes(item.date))) {
    const person = (report[entry.person] ??= { days: Object.fromEntries(days.map((day) => [day, 0])), total: 0, overtime: 0 });
    person.days[entry.date] += workedMinutes(entry);
    person.total += workedMinutes(entry);
  }
  for (const person of Object.values(report)) person.overtime = Math.max(0, person.total - FULL_WEEK);
  return report;
}

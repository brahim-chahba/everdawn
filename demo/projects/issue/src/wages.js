import { weekReport } from "./report.js";

export function wages(entries, monday, hourlyRate) {
  return Object.fromEntries(Object.entries(weekReport(entries, monday)).map(([person, { total, overtime }]) => {
    const paidMinutes = total - overtime + overtime * 1.25;
    return [person, Math.round(paidMinutes / 60 * hourlyRate)];
  }));
}

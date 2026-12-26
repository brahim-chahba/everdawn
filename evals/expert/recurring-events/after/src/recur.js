const { toUtc } = require("./zone.js");

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const weekdayOf = (day) => (((day + 3) % 7) + 7) % 7; // day 0, 1 January 1970, was a Thursday

// The days of the rule in order, as whole days since 1970, without its end.
function* days(first, repeat) {
  if (!repeat) { yield first; return; }
  const { every, interval = 1 } = repeat;
  if (every === "day") for (let day = first; ; day += interval) yield day;
  if (every === "week") {
    const wanted = [...new Set(repeat.weekdays ?? [WEEKDAYS[weekdayOf(first)]])].map((name) => WEEKDAYS.indexOf(name)).sort((a, b) => a - b);
    if (wanted.length === 0) return;
    for (let monday = first - weekdayOf(first); ; monday += 7 * interval) for (const weekday of wanted) if (monday + weekday >= first) yield monday + weekday;
  }
  const start = new Date(first * DAY);
  for (let month = start.getUTCMonth(), misses = 0; misses < 100; month += interval) {
    const day = new Date(Date.UTC(start.getUTCFullYear(), month, start.getUTCDate()));
    if (day.getUTCDate() !== start.getUTCDate()) { misses += 1; continue; }
    misses = 0;
    yield day.getTime() / DAY;
  }
}

exports.occurrences = (event, from, to) => {
  const [startsAfter, endsBefore] = [Date.parse(from), Date.parse(to)];
  const local = Date.parse(`${event.start}Z`);
  const first = Math.floor(local / DAY);
  const clock = local - first * DAY;
  const length = event.minutes * 60_000;
  const { count = Infinity, until } = event.repeat ?? {};
  const moved = new Map(Object.entries(event.moved ?? {}));
  const skip = new Set(event.skip);
  const lastMoved = Math.max(-Infinity, ...[...moved.keys()].map((date) => Date.parse(date) / DAY));
  const result = [];
  let used = 0;
  for (const day of days(first, event.repeat)) {
    const near = day * DAY < endsBefore + 2 * DAY;
    if (used >= count || (!near && day > lastMoved)) break;
    const inTime = (day + 3) * DAY + length > startsAfter; // else over long before, whatever the zone
    if (!inTime && day > lastMoved && !until) { used += 1; continue; }
    const date = dateOf(day);
    if (until && date > until) break;
    used += 1;
    if (skip.has(date) || (!moved.has(date) && !(near && inTime))) continue;
    const start = toUtc(moved.has(date) ? Date.parse(`${moved.get(date)}Z`) : day * DAY + clock, event.zone);
    const end = start + length;
    if (start < endsBefore && (length === 0 ? start >= startsAfter : end > startsAfter)) result.push({ date, start: new Date(start).toISOString(), end: new Date(end).toISOString() });
  }
  return result.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.date < b.date ? -1 : 1));
};

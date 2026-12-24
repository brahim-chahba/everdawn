const { DAY, formatTime, readTime } = require("./time.js");

const HORIZON_DAYS = 1000;

// Overlapping pauses become one; Infinity marks one that is still going on.
function mergePauses(pauses = []) {
  const merged = [];
  const list = pauses.map(({ from, to }) => [readTime(from), to === undefined || to === null ? Infinity : readTime(to)]);
  for (const [from, to] of list.sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

// The moment at which the clock has run for `minutes`, or null.
function reach(ticket, calendar, minutes) {
  let at = readTime(ticket.opened);
  let left = minutes;
  for (const [from, to] of mergePauses(ticket.pauses)) {
    if (to <= at) continue;
    if (from > at) {
      const before = calendar.between(at, from);
      if (before >= left && left > 0) break;
      if (left === 0 && calendar.addTo(at, 0) !== null && calendar.addTo(at, 0) <= from) break;
      left -= before;
    }
    if (to === Infinity) return null;
    at = to;
  }
  return calendar.addTo(at, left);
}

function lastWorkingDay(opened, calendar, count) {
  const first = Math.floor(readTime(opened) / DAY);
  let left = count;
  for (let day = first + 1; day <= first + HORIZON_DAYS; day += 1) {
    const spans = calendar.spansOf(day);
    if (spans.length > 0 && --left === 0) return Math.max(...spans.map(([, end]) => end));
  }
  return null;
}

function targetOf({ priority }, { targets }) {
  if (!Object.hasOwn(targets, priority)) throw new Error("Unknown priority: " + priority);
  const target = targets[priority];
  const [, days] = /^(\d+)d$/.exec(target) ?? [];
  return days === undefined ? { minutes: target } : { days: Number(days) };
}

const format = (at) => (at === null ? null : formatTime(at));

exports.dueAt = (ticket, plan) => {
  const { minutes, days } = targetOf(ticket, plan);
  return format(days === undefined ? reach(ticket, plan.calendar, minutes) : lastWorkingDay(ticket.opened, plan.calendar, days));
};

exports.escalations = (ticket, plan) => {
  const { minutes, days } = targetOf(ticket, plan);
  const list = (plan.escalation ?? []).map((percent, index) => {
    if (days !== undefined) return { level: index + 1, at: percent === 100 ? exports.dueAt(ticket, plan) : null };
    return { level: index + 1, at: format(reach(ticket, plan.calendar, Math.ceil((minutes * percent) / 100))) };
  });
  return list.filter(({ at }) => at !== null).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
};

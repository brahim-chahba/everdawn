const { DAY, bad, formatTime, readClock, readDate, readTime } = require("./time.js");

const DAYS = ["thu", "fri", "sat", "sun", "mon", "tue", "wed"]; // 1970-01-01 was a Thursday
const HORIZON = 1000 * DAY;

function readSpan(text) {
  const parts = typeof text === "string" ? text.split("-") : [];
  if (parts.length !== 2) bad(text);
  const [start, end] = parts.map((part) => readClock(part, text));
  if (start === DAY) bad(text);
  return [start, end > start ? end : end + DAY];
}

// covers(day) tells whether an exception applies, size how many days it covers.
function readException([key, list], order) {
  const spans = list.map(readSpan);
  if (key.startsWith("*-")) {
    try { readDate("2000-" + key.slice(2)); } catch { bad(key); }
    return { spans, order, size: 1, yearly: true, covers: (day) => new Date(day * 86400000).toISOString().slice(5, 10) === key.slice(2) };
  }
  const parts = key.split("/");
  if (parts.length > 2) bad(key);
  let first;
  let last;
  try { [first, last = first] = parts.map(readDate); } catch { bad(key); }
  if (last < first) bad(key);
  return { spans, order, size: last - first + 1, yearly: false, covers: (day) => day >= first && day <= last };
}

exports.createCalendar = ({ hours, exceptions = {}, parent } = {}) => {
  const own = hours && new Map(Object.entries(hours).map(([day, list]) => [DAYS.includes(day) ? day : bad(day), list.map(readSpan)]));
  const special = Object.entries(exceptions).map(readException).sort((a, b) => a.size - b.size || a.yearly - b.yearly || b.order - a.order);

  const exceptionFor = (day) => special.find((item) => item.covers(day))?.spans ?? parent?.exceptionFor(day);
  const hoursFor = (day) => (own ? own.get(DAYS[day % 7]) ?? [] : parent?.hoursFor(day) ?? []);
  // The spans that begin on a day, as minutes since 1970.
  const spansOf = (day) => (exceptionFor(day) ?? hoursFor(day)).map(([start, end]) => [day * DAY + start, day * DAY + end]);

  // Separate open periods in order, from the one that is open at `from` or comes next, up to `to`.
  function* periods(from, to) {
    let current = null;
    for (let day = Math.floor(from / DAY) - 1; day * DAY < to; day += 1) {
      for (const [start, end] of spansOf(day).sort((a, b) => a[0] - b[0])) {
        if (current && start <= current[1]) current[1] = Math.max(current[1], end);
        else {
          if (current && current[1] > from) yield current;
          current = [start, end];
        }
      }
    }
    if (current && current[1] > from) yield current;
  }

  const between = (from, to) => {
    let sum = 0;
    for (const [start, end] of periods(from, to)) sum += Math.max(0, Math.min(end, to) - Math.max(start, from));
    return sum;
  };
  const addTo = (from, minutes) => {
    let left = minutes;
    for (const [start, end] of periods(from, from + HORIZON + 1)) {
      const begin = Math.max(start, from);
      const at = begin + left;
      if (minutes === 0 ? begin < end : at <= end) return at <= from + HORIZON ? at : null;
      left -= end - begin;
    }
    return null;
  };

  return {
    exceptionFor, hoursFor, spansOf, between, addTo,
    isOpen: (time) => { const at = readTime(time); return between(at, at + 1) === 1; },
    minutesBetween: (from, to) => { const [a, b] = [readTime(from), readTime(to)]; return a <= b ? between(a, b) : -between(b, a); },
    add(time, minutes) {
      if (!Number.isSafeInteger(minutes) || minutes < 0) bad(minutes);
      const at = addTo(readTime(time), minutes);
      return at === null ? null : formatTime(at);
    },
    next(time) { return this.add(time, 0); },
  };
};

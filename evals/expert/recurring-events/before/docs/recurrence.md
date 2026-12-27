# Recurring events

`occurrences(event, from, to)` in src/recur.js returns the occurrences of an event that overlap the time from `from` to `to`, two ISO strings in UTC. Each is `{ date, start, end }`: `date` is the local date the rule gives it, such as `2026-03-29`, and `start` and `end` are ISO strings in UTC as `Date.prototype.toISOString` writes them.

An event is

```
{ start: "2026-03-01T09:30",   // local time in the zone
  zone: "Europe/Berlin",
  minutes: 45,                 // 0 or more
  repeat: { every: "week", interval: 2, weekdays: ["MO", "TH"], count: 10, until: "2026-12-31" },
  skip: ["2026-04-06"],
  moved: { "2026-05-04": "2026-05-05T11:00" } }
```

`repeat`, `skip` and `moved` can be missing. Without `repeat` the event takes place once, on the date of `start`.

## The rule

- `every` is `day`, `week` or `month`. `interval` is 1 if it is missing; with 2, every second day, week or month counts, starting with the one of `start`.
- `week`: the event takes place on each of the `weekdays` (`MO TU WE TH FR SA SU`), in a week that starts on Monday. If they are missing, it is the weekday of `start`. Nothing takes place before the date of `start`, and that date itself counts only if its weekday is listed.
- `month`: the event takes place on the day of the month of `start`. A month without that day has no occurrence, and is not replaced by another day.
- `count` ends the series after that many occurrences, `until` after that local date, which is included. If both are given, the first to be reached ends it. If neither is, the series never ends.
- Dates in `skip` do not take place. An occurrence in `moved` starts at the given local time instead and keeps its `date`; if a date is in both, it is skipped. Both still use up one of `count`. Dates in `skip` and `moved` that the rule does not give are ignored.

## Time

- Every occurrence starts at the same local time, whatever the offset of the zone is on that day.
- A local time that a clock change leaves out is moved forward by the length of the gap: 02:30 becomes 03:30 if the clock jumps from 02:00 to 03:00.
- A local time that a clock change repeats means the first of the two.
- `end` is `minutes` after `start` in real time.

## The result

- An occurrence is in the result if it starts before `to` and ends after `from`. One of 0 minutes is in it if it starts at `from` or later and before `to`.
- What counts is the time at which it really takes place, also for a moved one, however far it was moved.
- The result is sorted by `start`, then by `date`.
- A series that began many years ago, or never ends, must not be slow: a year of a daily event takes well under a second.

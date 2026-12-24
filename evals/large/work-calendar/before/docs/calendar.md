# Calendars

Times are texts such as "2026-03-02T09:30" (local time, minutes, no zone). Dates are "2026-03-02". Days are "mon" to "sun". There is no daylight saving time.

createCalendar({ hours, exceptions, parent }) returns a calendar.

- hours maps a day to its working spans: { mon: ["09:00-12:00", "13:00-17:00"] }. A day that is missing has none.
- A span may end at "24:00". A span whose end is not after its start runs past midnight into the next day: "22:00-06:00" on fri ends on Saturday at 06:00. It belongs to Friday.
- Spans that touch or overlap count once.
- exceptions maps a date, or a range "2026-12-24/2026-12-31" with both ends included, to a list of spans. They replace the hours of the day completely, also the part that would run past its midnight; an empty list is a day off. A span that began on the day before is not affected.
- If several exceptions cover a date, the one covering the fewest days wins; if that is a tie, the one written last.
- An exception may also be yearly: "*-12-25". A yearly exception counts as one day, but loses a tie against a dated one. "*-02-29" applies only in leap years.
- parent is another calendar. A calendar without hours uses those of its parent. Exceptions of the parent apply too, but any exception of the calendar itself that covers the date comes first, however many days it covers.
- Invalid input throws a RangeError that contains the faulty text: a time, date, day or span that does not exist (such as "2026-02-30" or "25:00"), a range whose end is before its start.

The calendar offers:

- isOpen(time): a span contains its start but not its end.
- minutesBetween(from, to): the working minutes between two times; negative if to is before from.
- add(time, minutes): the earliest time at which that many working minutes have passed since time. For 0 it is time itself if that is open, otherwise the next opening. minutes must be a whole number of at least 0, otherwise a RangeError. If there is no such time within 1000 days after time, add returns null.
- next(time): the same as add(time, 0).

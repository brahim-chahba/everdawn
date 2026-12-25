# Shiftbook

Shiftbook adds up the hours of a team. An entry is `{ person, date: "2026-12-14", start: "09:00", end: "17:30", breakMinutes: 30 }`.

- `workedMinutes(entry)` in `src/time.js`: the paid minutes of one entry.
- `weekReport(entries, monday)` in `src/report.js`: per person, the minutes of each day from Monday to Sunday, the total, and the overtime above 40 hours.
- `wages(entries, monday, hourlyRate)` in `src/wages.js`: per person, the pay for the week in cents. Overtime is paid at 125%.

# Deadlines

dueAt(ticket, plan) returns when a ticket must be answered, or null if that never happens.

- plan is { calendar, targets, escalation }. targets maps a priority to working minutes. A priority that is not in targets throws an Error that names it.
- ticket is { opened, priority, pauses }. The clock runs in working time from opened on.
- pauses is an optional list of { from, to }. The clock stands still during a pause. A pause without to, or with to null, is still going on: dueAt returns null if the target was not reached before it. Pauses may overlap, come in any order and begin before opened.
- A deadline that is reached exactly when a pause begins is met: the pause does not move it.
- A target may also be "2d": that many working days. The deadline is then the end of the last span of the n-th working day after the day of opened. A day is a working day if a span begins on it. Pauses do not matter for such targets.

escalations(ticket, plan) returns a list of { level, at } in the order in which they happen. escalation lists percentages such as [50, 100, 150]; level counts from 1 in the order of that list. at is the moment at which that share of the target has passed, rounded up to a whole minute of working time. Levels that are never reached are left out. Levels at the same moment stay in the order of the list. For targets in days, only 100 counts and all other levels are left out.

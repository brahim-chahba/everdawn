# Reports

summary(tickets, plan, now) returns { met, missed, open, overdue, worst }.

- A ticket with answered (a time) is met if it was answered at or before dueAt, or if dueAt is null; otherwise it is missed.
- Any other ticket is overdue if now is after dueAt, otherwise open.
- The first four fields are numbers of tickets.
- worst is the id of the missed or overdue ticket that is the most working minutes behind dueAt, measured to its answer or to now, or null. On a tie the ticket that comes first in tickets wins.
- Tickets opened after now are ignored completely, also if they are invalid in some other way.

src/index.js exports createCalendar, dueAt, escalations and summary. No function modifies its arguments.

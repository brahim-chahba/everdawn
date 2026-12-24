const { dueAt } = require("./deadlines.js");

exports.summary = (tickets, plan, now) => {
  const result = { met: 0, missed: 0, open: 0, overdue: 0, worst: null };
  let most = -1;
  for (const ticket of tickets) {
    if (ticket.opened > now) continue;
    const due = dueAt(ticket, plan);
    const end = ticket.answered ?? now;
    const late = due !== null && end > due;
    result[ticket.answered ? (late ? "missed" : "met") : late ? "overdue" : "open"] += 1;
    const behind = late ? plan.calendar.minutesBetween(due, end) : -1;
    if (behind > most) [most, result.worst] = [behind, ticket.id];
  }
  return result;
};

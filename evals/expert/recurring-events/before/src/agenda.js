const { occurrences } = require("./recur.js");

// One line per occurrence of all the events, in order of time.
exports.agenda = (events, from, to) => events
  .flatMap((event) => occurrences(event, from, to).map((item) => ({ ...item, title: event.title })))
  .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
  .map((item) => `${item.start} ${item.title}`);

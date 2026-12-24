const { createCalendar } = require("./calendar.js");
const { formatTime, parseTime } = require("./time.js");

const OFFICE = createCalendar({ hours: { mon: ["09:00-17:00"], tue: ["09:00-17:00"], wed: ["09:00-17:00"], thu: ["09:00-17:00"], fri: ["09:00-17:00"] } });

// The first minute that is not needed any more. For 0 that is the given time, open or not.
exports.officeDeadline = (time, minutes) => OFFICE.add(time, minutes);
// Accepts everything Date.parse accepts, for example a time with seconds.
exports.roundTime = (text) => formatTime(Math.floor(parseTime(text)));
exports.inOffice = (time) => OFFICE.isOpen(time);

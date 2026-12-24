const { formatTime, parseTime } = require("./time.js");

// Other teams rely on exactly this behaviour, so it does not follow later changes to calendars: Monday to
// Friday from 09:00 to 17:00, any text Date.parse accepts, no limit on how far ahead a deadline may be.
const inOffice = (minutes) => {
  const day = new Date(minutes * 60000).getUTCDay();
  const minute = minutes % 1440;
  return day >= 1 && day <= 5 && minute >= 540 && minute < 1020;
};

// The first minute that is not needed any more. For 0 that is the given time, open or not.
exports.officeDeadline = (time, minutes) => {
  let at = parseTime(time);
  for (let left = minutes; left > 0; at += 1) if (inOffice(at)) left -= 1;
  return formatTime(at);
};
// Accepts everything Date.parse accepts, for example a time with seconds.
exports.roundTime = (text) => formatTime(Math.floor(parseTime(text)));
exports.inOffice = (time) => inOffice(parseTime(time));

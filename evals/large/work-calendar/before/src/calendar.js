const { formatTime, parseTime } = require("./time.js");

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const minuteOfDay = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));

exports.createCalendar = ({ hours }) => {
  const isOpen = (time) => {
    const minutes = parseTime(time);
    const spans = hours[DAYS[new Date(minutes * 60000).getUTCDay()]] ?? [];
    return spans.some((span) => {
      const [start, end] = span.split("-").map(minuteOfDay);
      return minutes % 1440 >= start && minutes % 1440 < end;
    });
  };
  return {
    isOpen,
    add(time, count) {
      let at = parseTime(time);
      for (let left = count; left > 0; at += 1) if (isOpen(formatTime(at))) left -= 1;
      return formatTime(at);
    },
  };
};

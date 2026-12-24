// Minutes since 1970-01-01T00:00, which make arithmetic easy.
exports.parseTime = (text) => Date.parse(text + "Z") / 60000;
exports.formatTime = (minutes) => new Date(minutes * 60000).toISOString().slice(0, 16);

const DAY = 1440;
exports.DAY = DAY;

const bad = (text) => { throw new RangeError("Invalid: " + text); };
exports.bad = bad;

// Days since 1970-01-01.
exports.readDate = (text) => {
  if (typeof text !== "string" || !/^\d{4}-\d\d-\d\d$/.test(text)) bad(text);
  const value = Date.parse(text + "T00:00Z");
  if (Number.isNaN(value) || new Date(value).toISOString().slice(0, 10) !== text) bad(text);
  return value / 86400000;
};

exports.readClock = (text, whole) => {
  const [, hour, minute] = /^(\d\d):(\d\d)$/.exec(text) ?? bad(whole);
  const value = Number(hour) * 60 + Number(minute);
  if (Number(minute) > 59 || value > DAY) bad(whole);
  return value;
};

exports.readTime = (text) => {
  if (typeof text !== "string" || text[10] !== "T") bad(text);
  const minute = exports.readClock(text.slice(11), text);
  if (minute === DAY) bad(text);
  let day;
  try { day = exports.readDate(text.slice(0, 10)); } catch { bad(text); }
  return day * DAY + minute;
};

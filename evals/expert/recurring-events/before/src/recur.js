const DAY = 24 * 60 * 60 * 1000;
const STEP = { day: DAY, week: 7 * DAY, month: 30 * DAY };

exports.occurrences = (event, from, to) => {
  const { every = "day", interval = 1, count = Infinity } = event.repeat ?? { count: 1 };
  const result = [];
  let time = Date.parse(`${event.start}Z`);
  for (let index = 0; index < count && time < Date.parse(to); index += 1) {
    const start = new Date(time).toISOString();
    const date = start.slice(0, 10);
    if (start >= from && !event.skip?.includes(date)) result.push({ date, start, end: new Date(time + event.minutes * 60_000).toISOString() });
    time += STEP[every] * interval;
  }
  return result;
};

const DAY = 24 * 60 * 60 * 1000;

export function relativeDay(date, today) {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / DAY);
  if (days === 0) return "today";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

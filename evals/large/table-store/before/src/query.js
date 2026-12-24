const CONDITIONS = {
  gt: (value, limit) => value !== null && value > limit,
  gte: (value, limit) => value !== null && value >= limit,
  lt: (value, limit) => value < limit,
  lte: (value, limit) => value <= limit,
  in: (value, list) => list.includes(value),
  not: (value, other) => value !== other,
};

function matches(value, wanted) {
  if (wanted === null || typeof wanted !== "object") return value === wanted;
  return Object.entries(wanted).every(([name, operand]) => CONDITIONS[name](value, operand));
}

function compare(a, b, field) {
  const descending = field.startsWith("-");
  const name = descending ? field.slice(1) : field;
  const [x, y] = [a[name], b[name]];
  if (x === y) return 0;
  const order = x === null ? 1 : y === null ? -1 : x < y ? -1 : 1;
  return descending ? -order : order;
}

exports.select = (rows, { where = {}, sort = [], limit, offset = 0 } = {}) => {
  const fields = [sort].flat();
  const found = rows.filter((row) => Object.entries(where).every(([name, wanted]) => matches(row[name], wanted)));
  found.sort((a, b) => {
    for (const field of fields) {
      const order = compare(a, b, field);
      if (order !== 0) return order;
    }
    return 0;
  });
  return found.slice(offset, limit ? offset + limit : undefined);
};

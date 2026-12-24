const { isDeepStrictEqual } = require("node:util");

const known = (value, limit) => value !== null && limit !== null;
const CONDITIONS = {
  gt: (value, limit) => known(value, limit) && value > limit,
  gte: (value, limit) => known(value, limit) && value >= limit,
  lt: (value, limit) => known(value, limit) && value < limit,
  lte: (value, limit) => known(value, limit) && value <= limit,
  in: (value, list) => list.some((item) => isDeepStrictEqual(value, item)),
  not: (value, other) => !isDeepStrictEqual(value, other),
};

function matches(value, wanted) {
  if (wanted === null || typeof wanted !== "object" || Array.isArray(wanted)) return isDeepStrictEqual(value, wanted);
  return Object.entries(wanted).every(([name, operand]) => CONDITIONS[name](value, operand));
}

function compare(a, b, field) {
  const descending = field.startsWith("-");
  const name = descending ? field.slice(1) : field;
  const [x, y] = [a[name], b[name]];
  if (x === y) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return (x < y ? -1 : 1) * (descending ? -1 : 1);
}

exports.select = (rows, { where = {}, sort = [], limit = Infinity, offset = 0 } = {}) => {
  const fields = [sort].flat();
  const found = rows.filter((row) => Object.entries(where).every(([name, wanted]) => matches(row[name], wanted)));
  found.sort((a, b) => {
    for (const field of fields) {
      const order = compare(a, b, field);
      if (order !== 0) return order;
    }
    return 0;
  });
  return found.slice(offset, offset + limit);
};

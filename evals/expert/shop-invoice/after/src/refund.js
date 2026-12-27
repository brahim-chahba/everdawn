const { portion, taxOf } = require("./money.js");

const fail = () => { throw Object.assign(new Error("BAD_RETURN"), { code: "BAD_RETURN" }); };
const sum = (values) => values.reduce((a, b) => a + b, 0);

exports.refund = (invoice, earlier, returned) => {
  const wanted = new Map();
  for (const { id, quantity } of returned) {
    if (!Number.isSafeInteger(quantity) || quantity < 0 || !invoice.lines.some((line) => line.id === id)) fail();
    wanted.set(id, (wanted.get(id) ?? 0) + quantity);
  }
  const before = (id) => sum(earlier.flatMap((item) => item.lines).filter((line) => line.id === id).map((line) => line.quantity));
  const paid = (line, pieces) => (pieces === 0 ? 0 : portion(line.total, pieces, line.quantity));
  let left = 0;
  const lines = [];
  for (const line of invoice.lines) {
    const old = before(line.id);
    const quantity = wanted.get(line.id) ?? 0;
    if (old + quantity > line.quantity) fail();
    left += line.quantity - old - quantity;
    if (wanted.has(line.id)) lines.push({ id: line.id, quantity, amount: paid(line, old + quantity) - paid(line, old) });
  }
  const rateOf = new Map(invoice.lines.map((line) => [line.id, line.tax]));
  const shipped = left === 0 && !earlier.some((item) => item.shipping > 0);
  const taxes = invoice.taxes.map(({ rate, sum: billed }) => {
    const goods = sum(lines.filter((line) => rateOf.get(line.id) === rate).map((line) => line.amount));
    const shipping = shipped ? billed - sum(invoice.lines.filter((line) => line.tax === rate).map((line) => line.total)) : 0;
    const open = billed - sum(earlier.flatMap((item) => item.taxes).filter((item) => item.rate === rate).map((item) => item.sum));
    return { rate, sum: goods + shipping, tax: taxOf(open, rate) - taxOf(open - goods - shipping, rate) };
  });
  const shipping = shipped ? invoice.shipping : 0;
  return { lines, shipping, taxes, total: sum(lines.map((line) => line.amount)) + shipping };
};

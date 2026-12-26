const { round } = require("./money.js");

exports.refund = (invoice, earlier, returned) => {
  const lines = returned.map(({ id, quantity }) => {
    const line = invoice.lines.find((item) => item.id === id);
    if (!line || quantity > line.quantity) throw Object.assign(new Error("BAD_RETURN"), { code: "BAD_RETURN" });
    return { id, quantity, amount: round((line.total * quantity) / line.quantity) };
  });
  const amount = lines.reduce((sum, line) => sum + line.amount, 0);
  return { lines, shipping: 0, taxes: [], total: amount };
};

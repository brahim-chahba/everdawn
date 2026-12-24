const { fail } = require("./errors.js");
const { formatEuro } = require("./money.js");

const refunded = (order) => (order.refunds ?? []).reduce((sum, { amount }) => sum + amount, 0);
exports.refunded = refunded;

exports.refund = (order, amount) => {
  const left = order.total - refunded(order);
  if (!Number.isInteger(amount) || amount < 1 || amount > left) fail("OVER_REFUND", "Only " + formatEuro(left) + " can be refunded");
  return { ...order, refunds: [...(order.refunds ?? []), { amount }] };
};

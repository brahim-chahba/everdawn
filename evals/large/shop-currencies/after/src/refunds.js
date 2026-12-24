const { fail } = require("./errors.js");
const { currencyOf, formatMoney } = require("./money.js");

const refunded = (order) => (order.refunds ?? []).reduce((sum, { amount }) => sum + amount, 0);
exports.refunded = refunded;

exports.refund = (order, amount) => {
  const left = order.total - refunded(order);
  if (!Number.isInteger(amount) || amount < 1 || amount > left) fail("OVER_REFUND", "Only " + formatMoney(left, currencyOf(order)) + " can be refunded");
  return { ...order, refunds: [...(order.refunds ?? []), { amount }] };
};

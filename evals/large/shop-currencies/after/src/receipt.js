const { currencyOf, formatMoney } = require("./money.js");
const { refunded } = require("./refunds.js");

exports.receipt = (order) => {
  const show = (amount) => formatMoney(amount, currencyOf(order));
  const rows = order.lines.map((line) => line.quantity + " x " + line.name + ": " + show(line.price * line.quantity));
  if (order.discount) rows.push("Discount: " + show(-order.discount));
  rows.push("Shipping: " + (order.shipping ? show(order.shipping) : "free"));
  rows.push("Total: " + show(order.total) + " (VAT " + show(order.tax) + ")");
  const back = refunded(order);
  if (back) rows.push("Refunded: " + show(back));
  return rows.join("\n");
};

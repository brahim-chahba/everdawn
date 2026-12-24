const { formatEuro } = require("./money.js");
const { refunded } = require("./refunds.js");

exports.receipt = (order) => {
  const rows = order.lines.map((line) => line.quantity + " x " + line.name + ": " + formatEuro(line.price * line.quantity));
  if (order.discount) rows.push("Discount: " + formatEuro(-order.discount));
  rows.push("Shipping: " + (order.shipping ? formatEuro(order.shipping) : "free"));
  rows.push("Total: " + formatEuro(order.total) + " (VAT " + formatEuro(order.tax) + ")");
  const back = refunded(order);
  if (back) rows.push("Refunded: " + formatEuro(back));
  return rows.join("\n");
};

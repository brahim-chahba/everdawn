const { currencyOf, toDecimal } = require("./money.js");
const { refunded } = require("./refunds.js");

const AMOUNTS = ["subtotal", "discount", "shipping", "tax", "total", "refunded"];

exports.toCsv = (orders) => {
  const rows = orders.map((order) => {
    const amounts = AMOUNTS.map((column) => (column === "refunded" ? refunded(order) : order[column]));
    return [order.id, ...amounts.map((amount) => toDecimal(amount, currencyOf(order))), currencyOf(order)];
  });
  return [["id", ...AMOUNTS, "currency"], ...rows].map((row) => row.join(",") + "\n").join("");
};

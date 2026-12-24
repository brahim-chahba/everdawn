const { refunded } = require("./refunds.js");

const COLUMNS = ["id", "subtotal", "discount", "shipping", "tax", "total", "refunded"];

exports.toCsv = (orders) => {
  const rows = orders.map((order) => {
    const amounts = COLUMNS.slice(1).map((column) => (column === "refunded" ? refunded(order) : order[column]));
    return [order.id, ...amounts.map((cents) => (cents / 100).toFixed(2))];
  });
  return [COLUMNS, ...rows].map((row) => row.join(",") + "\n").join("");
};

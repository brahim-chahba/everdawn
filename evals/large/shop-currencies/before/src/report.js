const { formatEuro } = require("./money.js");
const { refunded } = require("./refunds.js");

exports.salesReport = (orders) => {
  const total = orders.reduce((sum, order) => sum + order.total, 0);
  const back = orders.reduce((sum, order) => sum + refunded(order), 0);
  return { orders: orders.length, total, refunded: back, text: orders.length + " orders, " + formatEuro(total) + ", refunded " + formatEuro(back) };
};

const { currencyOf, formatMoney } = require("./money.js");
const { refunded } = require("./refunds.js");

exports.salesReport = (orders) => {
  const totals = {};
  for (const currency of [...new Set(orders.map(currencyOf))].sort()) {
    const own = orders.filter((order) => currencyOf(order) === currency);
    totals[currency] = {
      orders: own.length,
      total: own.reduce((sum, order) => sum + order.total, 0),
      refunded: own.reduce((sum, order) => sum + refunded(order), 0),
    };
  }
  const text = Object.entries(totals).map(([currency, sum]) => currency + ": " + sum.orders + (sum.orders === 1 ? " order, " : " orders, ") + formatMoney(sum.total, currency) + ", refunded " + formatMoney(sum.refunded, currency));
  return { orders: orders.length, totals, text: text.join("\n") };
};

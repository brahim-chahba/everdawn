const { fail } = require("./errors.js");

const RATES = new Map([
  ["EUR", { cost: 490, freeFrom: 5000 }],
  ["USD", { cost: 590, freeFrom: 6000 }],
  ["JPY", { cost: 800, freeFrom: 8000 }],
  ["KWD", { cost: 1500, freeFrom: 15000 }],
]);

exports.shippingFor = (amount, currency) => {
  const { cost, freeFrom } = RATES.get(currency) ?? fail("NO_SHIPPING", "No shipping price in " + currency);
  return amount >= freeFrom ? 0 : cost;
};

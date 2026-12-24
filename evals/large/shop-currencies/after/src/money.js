const DIGITS = { JPY: 0, KWD: 3 };

exports.DEFAULT_CURRENCY = "EUR";
exports.currencyOf = (item) => item.currency ?? exports.DEFAULT_CURRENCY;
exports.toDecimal = (amount, currency) => {
  const digits = DIGITS[currency] ?? 2;
  return (amount / 10 ** digits).toFixed(digits);
};
exports.formatMoney = (amount, currency = exports.DEFAULT_CURRENCY) => exports.toDecimal(amount, currency) + " " + currency;

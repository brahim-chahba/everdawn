const { fail } = require("./errors.js");
const { currencyOf } = require("./money.js");

exports.discountFor = (coupon, subtotal, currency) => {
  if (!coupon) return 0;
  const { type, value } = coupon;
  if (type === "percent" && value > 0 && value <= 100) return Math.round((subtotal * value) / 100);
  if (type === "fixed" && Number.isInteger(value) && value > 0) {
    if (currencyOf(coupon) !== currency) fail("CURRENCY_MISMATCH", "The coupon is in " + currencyOf(coupon) + ", not " + currency);
    return Math.min(value, subtotal);
  }
  return fail("BAD_COUPON", "Invalid coupon");
};

const { fail } = require("./errors.js");

exports.discountFor = (coupon, subtotal) => {
  if (!coupon) return 0;
  const { type, value } = coupon;
  if (type === "percent" && value > 0 && value <= 100) return Math.round((subtotal * value) / 100);
  if (type === "fixed" && Number.isInteger(value) && value > 0) return Math.min(value, subtotal);
  return fail("BAD_COUPON", "Invalid coupon");
};

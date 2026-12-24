const { discountFor } = require("./coupons.js");
const { fail } = require("./errors.js");
const { currencyOf } = require("./money.js");
const { shippingFor } = require("./shipping.js");
const { taxFor } = require("./tax.js");

exports.placeOrder = (cart, { id, coupon } = {}) => {
  const lines = cart.lines();
  if (lines.length === 0) fail("EMPTY_CART", "The cart is empty");
  const currency = currencyOf(lines[0]);
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const discount = discountFor(coupon, subtotal, currency);
  const shipping = shippingFor(subtotal - discount, currency);
  const tax = taxFor(lines, subtotal, discount);
  return { id, currency, lines, subtotal, discount, shipping, tax, total: subtotal - discount + shipping };
};

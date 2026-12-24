exports.CODES = ["EMPTY_CART", "UNKNOWN_PRODUCT", "BAD_QUANTITY", "BAD_COUPON", "OVER_REFUND"];

exports.fail = (code, message) => {
  if (!exports.CODES.includes(code)) throw new Error("Unregistered error code: " + code);
  throw Object.assign(new Error(message), { code });
};

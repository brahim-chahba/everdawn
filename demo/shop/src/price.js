exports.total = (items, coupon, today = new Date().toISOString().slice(0, 10)) => {
  let sum = 0;
  for (const item of items) {
    const discount = item.quantity > 10 ? 0.9 : 1;
    sum += Math.round(item.price * discount) * item.quantity;
  }
  if (coupon && today < coupon.until) sum = sum * (1 - coupon.percent / 100);
  return sum;
};

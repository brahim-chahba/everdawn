const { round, share } = require("./money.js");

const sum = (values) => values.reduce((a, b) => a + b, 0);

exports.invoice = (order, shop) => {
  const lines = order.lines.map((line) => {
    const goods = shop.goods[line.sku];
    const tier = goods.tiers?.find(({ from }) => line.quantity >= from);
    const price = line.quantity * (tier ?? goods).price;
    return { ...line, tax: goods.tax, price, discount: 0, total: price };
  });
  const vouchers = [];
  const refused = [];
  for (const code of order.codes ?? []) {
    const voucher = shop.vouchers[code];
    if (!voucher) { refused.push({ code, reason: "UNKNOWN" }); continue; }
    const cost = sum(lines.map((line) => line.total));
    if (cost < voucher.min) { refused.push({ code, reason: "MINIMUM" }); continue; }
    const discount = voucher.amount ?? Math.min(round((cost * voucher.percent) / 100), voucher.max ?? Infinity);
    share(discount, lines.map((line) => line.total)).forEach((part, index) => { lines[index].discount += part; lines[index].total -= part; });
    vouchers.push({ code, discount });
  }
  const goods = sum(lines.map((line) => line.total));
  const shipping = goods >= shop.shipping.freeFrom ? 0 : shop.shipping.price;
  const taxes = [];
  for (const line of lines) {
    const { tax: rate } = shop.goods[line.sku];
    const entry = taxes.find((item) => item.rate === rate) ?? taxes[taxes.push({ rate, sum: 0, tax: 0 }) - 1];
    entry.sum += line.total;
    entry.tax += round((line.total * rate) / (100 + rate));
  }
  return { lines, vouchers, refused, shipping, taxes, total: goods + shipping };
};

const { portion, share, taxOf } = require("./money.js");

const sum = (values) => values.reduce((a, b) => a + b, 0);

exports.invoice = (order, shop) => {
  const goodsOf = (line) => shop.goods[line.sku];
  const bought = new Map();
  for (const { sku, quantity } of order.lines) bought.set(sku, (bought.get(sku) ?? 0) + quantity);
  const lines = order.lines.map(({ id, sku, quantity }) => {
    const goods = shop.goods[sku];
    const tier = (goods.tiers ?? []).filter(({ from }) => from <= bought.get(sku)).sort((a, b) => b.from - a.from)[0];
    const price = quantity * (tier ?? goods).price;
    return { id, sku, quantity, tax: goods.tax, price, discount: 0, total: price };
  });

  const codes = order.codes ?? [];
  const known = (code) => Object.hasOwn(shop.vouchers, code);
  const real = new Set(codes.filter(known));
  const linesOf = ({ group }) => lines.filter((line) => group === undefined || goodsOf(line).group === group);
  const refused = [];
  const accepted = [];
  codes.forEach((code, index) => {
    const voucher = known(code) ? shop.vouchers[code] : undefined;
    const reason = !voucher ? "UNKNOWN"
      : codes.indexOf(code) < index ? "TWICE"
        : voucher.alone && real.size > 1 ? "ALONE"
          : linesOf(voucher).length === 0 ? "NOTHING"
            : sum(linesOf(voucher).map((line) => line.price)) < (voucher.min ?? 0) ? "MINIMUM" : undefined;
    if (reason) refused.push({ code, reason });
    else accepted.push({ code, voucher });
  });

  const inOrder = [...accepted.filter(({ voucher }) => voucher.percent !== undefined), ...accepted.filter(({ voucher }) => voucher.percent === undefined)];
  const vouchers = inOrder.map(({ code, voucher }) => {
    const mine = linesOf(voucher);
    const cost = sum(mine.map((line) => line.total));
    const discount = voucher.percent === undefined ? Math.min(voucher.amount, cost) : Math.min(portion(cost, voucher.percent, 100), voucher.max ?? Infinity);
    share(discount, mine.map((line) => line.total)).forEach((part, index) => { mine[index].discount += part; mine[index].total -= part; });
    return { code, discount };
  });

  const cost = sum(lines.map((line) => line.total));
  const shipping = cost >= (shop.shipping.freeFrom ?? Infinity) ? 0 : shop.shipping.price;
  const rates = [...new Set(lines.map((line) => line.tax))].sort((a, b) => a - b);
  const sums = rates.map((rate) => sum(lines.filter((line) => line.tax === rate).map((line) => line.total)));
  const parts = cost === 0 ? rates.map((_, index) => (index === rates.length - 1 ? shipping : 0)) : share(shipping, sums);
  const taxes = rates.map((rate, index) => ({ rate, sum: sums[index] + parts[index], tax: taxOf(sums[index] + parts[index], rate) }));
  return { lines, vouchers, refused, shipping, taxes, total: cost + shipping };
};

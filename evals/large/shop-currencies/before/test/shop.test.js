const assert = require("node:assert");
const shop = require("../src/index.js");

const catalog = shop.createCatalog([{ sku: "tea", name: "Tea", price: 1200, vat: 7 }, { sku: "cup", name: "Cup", price: 1990, vat: 19 }]);
const cart = shop.createCart(catalog);
cart.add("tea", 2);
cart.add("cup");
const order = shop.placeOrder(cart, { id: "o1", coupon: { type: "percent", value: 10 } });
assert.deepEqual([order.subtotal, order.discount, order.shipping, order.total], [4390, 439, 490, 4441]);
const later = shop.refund(order, 1000);
assert.equal(order.refunds, undefined);
assert.throws(() => shop.refund(later, 4000), { code: "OVER_REFUND" });
assert.deepEqual(shop.salesReport([later]), { orders: 1, total: 4441, refunded: 1000, text: "1 orders, 44.41 EUR, refunded 10.00 EUR" });
assert.equal(shop.toCsv([later]).split("\n")[1], "o1,43.90,4.39,4.90,4.27,44.41,10.00");
assert.match(shop.receipt(order), /Discount: -4\.39 EUR/);

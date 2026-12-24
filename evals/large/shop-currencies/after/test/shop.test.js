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
assert.deepEqual(shop.salesReport([later]), { orders: 1, totals: { EUR: { orders: 1, total: 4441, refunded: 1000 } }, text: "EUR: 1 order, 44.41 EUR, refunded 10.00 EUR" });
assert.equal(shop.toCsv([later]).split("\n")[1], "o1,43.90,4.39,4.90,4.27,44.41,10.00,EUR");
assert.match(shop.receipt(order), /Discount: -4\.39 EUR/);

const mixed = shop.createCart(shop.createCatalog([{ sku: "jp", name: "Fan", price: 3000, vat: 10, currency: "JPY" }, { sku: "eu", name: "Pen", price: 100, vat: 19 }]));
mixed.add("jp");
assert.throws(() => mixed.add("eu"), { code: "CURRENCY_MISMATCH" });
const yen = shop.placeOrder(mixed, { id: "o2" });
assert.deepEqual([yen.currency, yen.shipping, yen.total], ["JPY", 800, 3800]);
assert.deepEqual(Object.keys(shop.salesReport([yen, later]).totals), ["EUR", "JPY"]);
assert.throws(() => shop.placeOrder(mixed, { coupon: { type: "fixed", value: 5 } }), { code: "CURRENCY_MISMATCH" });

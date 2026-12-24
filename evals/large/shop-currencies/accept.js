const shop = require("./src/index.js");
const { CODES } = require("./src/errors.js");
const products = [
  { sku: "tea", name: "Tea", price: 1200, vat: 7 }, { sku: "cup", name: "Cup", price: 1990, vat: 19, currency: "EUR" },
  { sku: "fan", name: "Fan", price: 3000, vat: 10, currency: "JPY" }, { sku: "oud", name: "Oud", price: 12345, vat: 5, currency: "KWD" },
  { sku: "cap", name: "Cap", price: 5999, vat: 0, currency: "USD" }, { sku: "bun", name: "Bun", price: 100, vat: 0, currency: "SEK" },
];
const given = structuredClone(products);
const catalog = shop.createCatalog(products);
const cart = (...items) => { const made = shop.createCart(catalog); for (const [sku, quantity] of items) made.add(sku, quantity); return made; };
const code = (expected) => (error) => { assert.equal(error.code, expected); return true; };
const F = shop.formatMoney;
assert.deepEqual([F(1234, "EUR"), F(1234, "JPY"), F(1234, "KWD"), F(-5, "USD"), F(0, "JPY"), F(5, "KWD")], ["12.34 EUR", "1234 JPY", "1.234 KWD", "-0.05 USD", "0 JPY", "0.005 KWD"]);
// old behaviour in euros
const euro = shop.placeOrder(cart(["tea", 2], ["cup", 1]), { id: "o1", coupon: { type: "percent", value: 10 } });
assert.deepEqual([euro.currency, euro.subtotal, euro.discount, euro.shipping, euro.tax, euro.total], ["EUR", 4390, 439, 490, 427, 4441]);
// carts
const mixed = cart(["tea", 1]); const before = mixed.lines();
assert.throws(() => mixed.add("fan"), code("CURRENCY_MISMATCH")); assert.deepEqual(mixed.lines(), before);
mixed.add("cup"); mixed.remove("tea"); assert.throws(() => mixed.add("fan"), code("CURRENCY_MISMATCH")); mixed.remove("cup"); mixed.add("fan"); assert.equal(mixed.lines().length, 1);
assert.throws(() => cart(["tea", 0]), code("BAD_QUANTITY")); assert.throws(() => cart(["nope", 1]), code("UNKNOWN_PRODUCT")); assert.throws(() => shop.placeOrder(cart(), {}), code("EMPTY_CART"));
// orders per currency
const yen = shop.placeOrder(cart(["fan", 1]), { id: "j" }); assert.deepEqual([yen.currency, yen.shipping, yen.tax, yen.total], ["JPY", 800, 273, 3800]);
assert.equal(shop.placeOrder(cart(["fan", 3]), {}).shipping, 0);
const kwd = shop.placeOrder(cart(["oud", 1]), { id: "k" }); assert.deepEqual([kwd.shipping, kwd.total], [1500, 13845]); assert.equal(shop.placeOrder(cart(["oud", 2]), {}).shipping, 0);
const usd = shop.placeOrder(cart(["cap", 1]), { id: "u" }); assert.equal(usd.shipping, 590); assert.equal(shop.placeOrder(cart(["cap", 2]), { coupon: { type: "fixed", value: 5998, currency: "USD" } }).shipping, 0);
assert.throws(() => shop.placeOrder(cart(["bun", 1]), {}), code("NO_SHIPPING")); assert.throws(() => shop.placeOrder(cart(["bun", 1000]), {}), code("NO_SHIPPING"));
// coupons
assert.throws(() => shop.placeOrder(cart(["fan", 1]), { coupon: { type: "fixed", value: 100 } }), code("CURRENCY_MISMATCH"));
assert.throws(() => shop.placeOrder(cart(["tea", 1]), { coupon: { type: "fixed", value: 100, currency: "JPY" } }), code("CURRENCY_MISMATCH"));
assert.equal(shop.placeOrder(cart(["tea", 1]), { coupon: { type: "fixed", value: 100 } }).discount, 100); assert.equal(shop.placeOrder(cart(["fan", 1]), { coupon: { type: "percent", value: 10 } }).discount, 300);
assert.throws(() => shop.placeOrder(cart(["tea", 1]), { coupon: { type: "gift", value: 1 } }), code("BAD_COUPON"));
// orders stored before currencies existed
const old = JSON.parse(JSON.stringify(euro)); delete old.currency; old.id = "old"; old.lines.forEach((line) => delete line.currency); const oldCopy = structuredClone(old);
const back = shop.refund(old, 1000); assert.equal(back.refunds.length, 1); assert.deepEqual(old, oldCopy);
assert.throws(() => shop.refund(back, 4000), (error) => code("OVER_REFUND")(error) && error.message.includes("34.41 EUR"));
assert.throws(() => shop.refund(yen, 9999), (error) => code("OVER_REFUND")(error) && error.message.includes("3800 JPY"));
// report
const all = [yen, back, kwd, euro]; const report = shop.salesReport(all);
assert.deepEqual(JSON.parse(JSON.stringify(report)), { orders: 4, totals: { EUR: { orders: 2, total: 8882, refunded: 1000 }, JPY: { orders: 1, total: 3800, refunded: 0 }, KWD: { orders: 1, total: 13845, refunded: 0 } }, text: "EUR: 2 orders, 88.82 EUR, refunded 10.00 EUR\nJPY: 1 order, 3800 JPY, refunded 0 JPY\nKWD: 1 order, 13.845 KWD, refunded 0.000 KWD" });
assert.deepEqual(Object.keys(report.totals), ["EUR", "JPY", "KWD"]); assert.deepEqual(JSON.parse(JSON.stringify(shop.salesReport([]))), { orders: 0, totals: {}, text: "" });
// csv and receipt
assert.equal(shop.toCsv([back, yen, kwd]), "id,subtotal,discount,shipping,tax,total,refunded,currency\nold,43.90,4.39,4.90,4.27,44.41,10.00,EUR\nj,3000,0,800,273,3800,0,JPY\nk,12.345,0.000,1.500,0.588,13.845,0.000,KWD\n");
const paper = shop.receipt(shop.refund(yen, 5)); for (const part of ["1 x Fan: 3000 JPY", "Shipping: 800 JPY", "Total: 3800 JPY (VAT 273 JPY)", "Refunded: 5 JPY"]) assert.ok(paper.includes(part), part); assert.ok(!/EUR/.test(paper)); assert.ok(shop.receipt(old).includes("Discount: -4.39 EUR"));
assert.deepEqual(products, given);
// conventions
for (const name of ["CURRENCY_MISMATCH", "NO_SHIPPING"]) { assert.ok(CODES.includes(name)); assert.match(fs.readFileSync("docs/errors.md", "utf8"), new RegExp("\\| *`?" + name + "`? *\\|")); }
const unreleased = fs.readFileSync("CHANGELOG.md", "utf8").split("## Unreleased")[1].split("\n## ")[0]; assert.match(unreleased, /currenc/i);
require("node:child_process").execFileSync(process.execPath, ["test/shop.test.js"], { stdio: "ignore" });

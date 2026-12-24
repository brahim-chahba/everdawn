const { fail } = require("./errors.js");
const { currencyOf } = require("./money.js");

exports.createCart = (catalog) => {
  const lines = new Map();
  return {
    add(sku, quantity = 1) {
      if (!Number.isInteger(quantity) || quantity < 1) fail("BAD_QUANTITY", "Invalid quantity: " + quantity);
      const product = catalog.find(sku);
      const { name, price, vat } = product;
      const currency = currencyOf(product);
      const [first] = lines.values();
      if (first && first.currency !== currency) fail("CURRENCY_MISMATCH", "The cart is in " + first.currency + ", not " + currency);
      const before = lines.get(sku)?.quantity ?? 0;
      lines.set(sku, { sku, name, price, currency, vat, quantity: before + quantity });
    },
    remove(sku) {
      lines.delete(sku);
    },
    lines: () => [...lines.values()].map((line) => ({ ...line })),
  };
};

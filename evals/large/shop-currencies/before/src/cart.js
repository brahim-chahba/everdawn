const { fail } = require("./errors.js");

exports.createCart = (catalog) => {
  const lines = new Map();
  return {
    add(sku, quantity = 1) {
      if (!Number.isInteger(quantity) || quantity < 1) fail("BAD_QUANTITY", "Invalid quantity: " + quantity);
      const { name, price, vat } = catalog.find(sku);
      const before = lines.get(sku)?.quantity ?? 0;
      lines.set(sku, { sku, name, price, vat, quantity: before + quantity });
    },
    remove(sku) {
      lines.delete(sku);
    },
    lines: () => [...lines.values()].map((line) => ({ ...line })),
  };
};

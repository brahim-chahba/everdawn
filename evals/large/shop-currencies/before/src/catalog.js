const { fail } = require("./errors.js");

exports.createCatalog = (products) => {
  const bySku = new Map(products.map((product) => [product.sku, { ...product }]));
  return {
    find: (sku) => ({ ...(bySku.get(sku) ?? fail("UNKNOWN_PRODUCT", "Unknown product: " + sku)) }),
  };
};

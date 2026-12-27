const euro = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

exports.receipt = (invoice) => [
  ...invoice.lines.map((line) => `${line.quantity} x ${line.sku} ${euro(line.total)}`),
  `shipping ${euro(invoice.shipping)}`,
  `total ${euro(invoice.total)}`,
];

// VAT is part of the price, so it is taken out of the discounted amount of each rate.
exports.taxFor = (lines, subtotal, discount) => {
  const rates = new Map();
  for (const { vat, price, quantity } of lines) rates.set(vat, (rates.get(vat) ?? 0) + price * quantity);
  let tax = 0;
  for (const [rate, amount] of rates) {
    const paid = subtotal === 0 ? 0 : (amount * (subtotal - discount)) / subtotal;
    tax += Math.round((paid * rate) / (100 + rate));
  }
  return tax;
};

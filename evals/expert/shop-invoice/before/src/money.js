exports.round = (value) => Math.round(value);

// Divides an amount in proportion to the weights.
exports.share = (amount, weights) => {
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((weight) => Math.round((amount * weight) / sum));
};

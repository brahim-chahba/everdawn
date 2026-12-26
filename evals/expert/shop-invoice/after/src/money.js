// amount × top / bottom to the nearest cent, a half upwards. BigInt, because the product can pass 2^53.
exports.portion = (amount, top, bottom) => Number((2n * BigInt(amount) * BigInt(top) + BigInt(bottom)) / (2n * BigInt(bottom)));

// Divides an amount in proportion to the weights, so that the shares add up to it.
exports.share = (amount, weights) => {
  const all = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  if (all === 0n) return weights.map(() => 0);
  const exact = weights.map((weight, index) => ({ index, product: BigInt(amount) * BigInt(weight) }));
  const shares = exact.map(({ product }) => product / all);
  const left = Number(BigInt(amount) - shares.reduce((sum, part) => sum + part, 0n));
  const byLoss = exact.map(({ index, product }) => ({ index, lost: product % all })).sort((a, b) => (a.lost === b.lost ? a.index - b.index : a.lost > b.lost ? -1 : 1));
  for (const { index } of byLoss.slice(0, left)) shares[index] += 1n;
  return shares.map(Number);
};

exports.taxOf = (sum, rate) => exports.portion(sum, rate, 100 + rate);

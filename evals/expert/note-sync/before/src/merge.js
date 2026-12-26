const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

exports.merge = (base, ours, theirs) => {
  const conflicts = [];
  const result = ours;
  for (const key of Object.keys(theirs)) {
    if (same(ours[key], theirs[key])) continue;
    if (base[key] === undefined || same(base[key], ours[key])) result[key] = theirs[key];
    else if (!same(base[key], theirs[key])) conflicts.push({ path: [key], base: base[key], ours: ours[key], theirs: theirs[key] });
  }
  return { result, conflicts };
};

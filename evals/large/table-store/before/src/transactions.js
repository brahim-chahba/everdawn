// Records are never changed in place, so a shallow copy of each table is a complete snapshot.
exports.createTransactions = (tables, publish) => {
  let changes = [];
  let depth = 0;
  return {
    record: (change) => changes.push(change),
    run(fn) {
      const snapshot = new Map([...tables].map(([name, rows]) => [name, new Map(rows)]));
      depth += 1;
      let result;
      try {
        result = fn();
      } catch (error) {
        for (const [name, rows] of snapshot) tables.set(name, rows);
        depth -= 1;
        if (depth === 0) changes = [];
        throw error;
      }
      depth -= 1;
      if (depth === 0) {
        const done = changes;
        changes = [];
        done.forEach(publish);
      }
      return result;
    },
  };
};

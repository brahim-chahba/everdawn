// Runs `work` while it holds all the names. Names are taken in one order, so two calls never wait for each other.
exports.createLocks = () => {
  const last = new Map();
  const take = async (name) => {
    const before = last.get(name);
    let release;
    const mine = new Promise((resolve) => { release = resolve; });
    last.set(name, mine);
    await before;
    return () => { if (last.get(name) === mine) last.delete(name); release(); };
  };
  return async (names, work) => {
    const releases = [];
    try {
      for (const name of [...new Set(names)].sort()) releases.push(await take(name));
      return await work();
    } finally {
      for (const release of releases) release();
    }
  };
};

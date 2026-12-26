// Remembers answers. Emptied whenever a grant, a group or the validity of a grant changes.
exports.createCache = () => {
  const answers = new Map();
  const name = (...parts) => JSON.stringify(parts);
  return {
    get: (user, action, path) => answers.get(name(user, action, path)),
    set: (user, action, path, answer) => { answers.set(name(user, action, path), answer); return answer; },
    clear: () => answers.clear(),
  };
};

// Remembers answers. Emptied whenever a grant changes.
exports.createCache = () => {
  let answers = {};
  return {
    get: (user, action, path) => answers[user + action + path],
    set: (user, action, path, answer) => { answers[user + action + path] = answer; return answer; },
    clear: () => { answers = {}; },
  };
};

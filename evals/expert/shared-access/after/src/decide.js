const { matches } = require("./paths.js");

// The grant that decides, or undefined. `groups` has the steps to each group of the user.
exports.decide = (grants, user, groups, action, path) => {
  const distance = ({ to }) => {
    if (to === `user:${user}`) return 0;
    if (to === "everyone") return Infinity;
    return to.startsWith("group:") ? groups.get(to.slice("group:".length)) : undefined;
  };
  const order = (a, b) => b.grant.pattern.depth - a.grant.pattern.depth || a.grant.pattern.kind - b.grant.pattern.kind
    || (a.steps === b.steps ? 0 : a.steps - b.steps) || (a.grant.effect === "deny" ? 0 : 1) - (b.grant.effect === "deny" ? 0 : 1) || a.grant.id - b.grant.id;
  return grants
    .filter((grant) => (grant.action === "*" || grant.action === action) && matches(grant.pattern, path))
    .map((grant) => ({ grant, steps: distance(grant) }))
    .filter(({ steps }) => steps !== undefined)
    .sort(order)[0]?.grant;
};

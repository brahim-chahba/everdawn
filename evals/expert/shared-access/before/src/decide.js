const { matches } = require("./paths.js");

// The grant that decides, or undefined.
exports.decide = (grants, user, groups, action, path) => grants
  .filter((grant) => grant.to === "everyone" || grant.to === `user:${user}` || groups.includes(grant.to.replace("group:", "")))
  .filter((grant) => (grant.action === "*" || grant.action === action) && matches(grant.path, path))
  .sort((a, b) => b.path.length - a.path.length)[0];

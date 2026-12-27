const { createCache } = require("./cache.js");
const { decide } = require("./decide.js");
const { createGroups } = require("./groups.js");
const { normalize } = require("./paths.js");

exports.createAccess = ({ now }) => {
  const groups = createGroups();
  const cache = createCache();
  const refused = [];
  let grants = [];

  function explain(user, action, path) {
    const short = normalize(path);
    const known = cache.get(user, action, short);
    if (known) return known;
    const valid = grants.filter((grant) => !grant.until || now() <= grant.until);
    const grant = decide(valid, user, groups.of(user), action, short);
    return cache.set(user, action, short, { allowed: grant?.effect === "allow", by: grant?.id ?? null });
  }

  function can(user, action, path) {
    const { allowed } = explain(user, action, path);
    if (!allowed) refused.push({ user, action, path, time: now() });
    return allowed;
  }

  return {
    addMember: (group, member) => groups.add(group, member),
    removeMember: (group, member) => groups.remove(group, member),
    grant(grant) {
      grants.push({ ...grant, id: grants.length + 1 });
      cache.clear();
      return grants.length;
    },
    revoke(id) {
      const before = grants.length;
      grants = grants.filter((grant) => grant.id !== id);
      cache.clear();
      return grants.length < before;
    },
    can,
    explain,
    visible: (user, paths) => paths.filter((path) => can(user, "read", path)),
    log: () => refused,
  };
};

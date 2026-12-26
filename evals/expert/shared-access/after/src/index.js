const { createCache } = require("./cache.js");
const { decide } = require("./decide.js");
const { fail } = require("./errors.js");
const { createGroups } = require("./groups.js");
const { normalize, parsePattern } = require("./paths.js");

exports.createAccess = ({ now }) => {
  const groups = createGroups();
  const cache = createCache();
  const refused = [];
  let grants = [];
  let lastId = 0;
  let validIds = "";

  function currentGrants() {
    const time = now();
    const valid = grants.filter((grant) => grant.until === undefined || time < grant.until);
    const ids = valid.map((grant) => grant.id).join();
    if (ids !== validIds) cache.clear();
    validIds = ids;
    return valid;
  }

  function answer(user, action, path) {
    const valid = currentGrants();
    const known = cache.get(user, action, path);
    if (known) return known;
    const grant = decide(valid, user, groups.of(user), action, path);
    let result = { allowed: grant?.effect === "allow", by: grant?.id ?? null };
    if (action === "write" && result.allowed) {
      const reading = answer(user, "read", path);
      if (!reading.allowed) result = reading;
    }
    return cache.set(user, action, path, result);
  }

  function explain(user, action, path) {
    if (action !== "read" && action !== "write") fail("BAD_ACTION");
    return { ...answer(user, action, normalize(path)) };
  }

  return {
    addMember(group, member) { groups.add(group, member); cache.clear(); },
    removeMember(group, member) { groups.remove(group, member); cache.clear(); },
    grant({ to, effect, action, path, until }) {
      if (!/^(everyone|(user|group):.+)$/s.test(to) || !["allow", "deny"].includes(effect) || !["read", "write", "*"].includes(action)) fail("BAD_GRANT");
      const pattern = parsePattern(path);
      grants.push({ id: lastId += 1, to, effect, action, pattern, until });
      return lastId;
    },
    revoke(id) {
      const before = grants.length;
      grants = grants.filter((grant) => grant.id !== id);
      return grants.length < before;
    },
    can(user, action, path) {
      const { allowed } = explain(user, action, path);
      if (!allowed) refused.push({ user, action, path: normalize(path), time: now() });
      return allowed;
    },
    explain,
    visible: (user, paths) => paths.filter((path) => {
      try { return explain(user, "read", path).allowed; } catch (error) { if (error.code === "BAD_PATH") return false; throw error; }
    }),
    log: () => refused.map((item) => ({ ...item })),
  };
};

const { fail } = require("./errors.js");

exports.createGroups = () => {
  const members = new Map();
  return {
    add(group, member) {
      if (!/^(user|group):./s.test(member)) fail("BAD_MEMBER");
      if (!members.has(group)) members.set(group, new Set());
      members.get(group).add(member);
    },
    remove(group, member) {
      if (!/^(user|group):./s.test(member)) fail("BAD_MEMBER");
      members.get(group)?.delete(member);
    },
    // The groups a user is in, with the number of steps to each.
    of(user) {
      const steps = new Map();
      let current = [`user:${user}`];
      for (let step = 1; current.length > 0; step += 1) {
        const next = [];
        for (const [group, list] of members) {
          if (steps.has(group) || !current.some((member) => list.has(member))) continue;
          steps.set(group, step);
          next.push(`group:${group}`);
        }
        current = next;
      }
      return steps;
    },
  };
};

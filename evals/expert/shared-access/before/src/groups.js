exports.createGroups = () => {
  const members = {};
  return {
    add(group, member) { (members[group] ??= []).push(member); },
    remove(group, member) { members[group].splice(members[group].indexOf(member), 1); },
    // The groups a user is in.
    of(user) {
      const found = Object.keys(members).filter((group) => members[group].includes(`user:${user}`));
      for (const group of found) for (const other of Object.keys(members)) if (members[other].includes(`group:${group}`)) found.push(other);
      return found;
    },
  };
};

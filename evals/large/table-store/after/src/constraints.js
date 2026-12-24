const { isDeepStrictEqual } = require("node:util");
const { fail } = require("./errors.js");

exports.checkUnique = (table, { key, fields }, rows, record) => {
  for (const [name, field] of Object.entries(fields)) {
    if (!field.unique || record[name] === null) continue;
    for (const other of rows.values()) {
      if (other[key] !== record[key] && isDeepStrictEqual(other[name], record[name])) fail("DUPLICATE", table + "." + name);
    }
  }
};

exports.checkRefs = (table, { fields }, record, rowsOf) => {
  for (const [name, field] of Object.entries(fields)) {
    if (!field.ref || record[name] === null) continue;
    if (!rowsOf(field.ref).has(record[name])) fail("BAD_REF", table + "." + name);
  }
};

// Works out the whole removal before anything is changed.
exports.planRemoval = (schema, rowsOf, table, key) => {
  const removed = [{ table, key }];
  const cleared = [];
  const restricting = [];
  const isRemoved = (name, id) => removed.some((item) => item.table === name && item.key === id);
  for (const target of removed) {
    for (const [name, definition] of Object.entries(schema)) {
      for (const [field, { ref, onDelete = "restrict" }] of Object.entries(definition.fields)) {
        if (ref !== target.table) continue;
        for (const row of rowsOf(name).values()) {
          if (row[field] !== target.key) continue;
          const item = { table: name, key: row[definition.key], field };
          if (onDelete === "cascade") {
            if (!isRemoved(name, item.key)) removed.push(item);
          } else (onDelete === "clear" ? cleared : restricting).push(item);
        }
      }
    }
  }
  const blocker = restricting.find((item) => !isRemoved(item.table, item.key));
  if (blocker) fail("IN_USE", table + " " + key + " is used by " + blocker.table + " " + blocker.key);
  return { removed, cleared: cleared.filter((item) => !isRemoved(item.table, item.key)) };
};

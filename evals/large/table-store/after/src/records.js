const { fail } = require("./errors.js");

const TYPES = {
  string: (value) => typeof value === "string",
  number: (value) => Number.isFinite(value),
  boolean: (value) => typeof value === "boolean",
  list: (value) => Array.isArray(value),
};

function check(table, name, field, value) {
  if (value === null) {
    if (!field.optional) fail("MISSING", table + "." + name);
  } else if (!TYPES[field.type](value)) fail("TYPE", table + "." + name + " must be a " + field.type);
}

function known(table, fields, record) {
  for (const name of Object.keys(record)) if (!Object.hasOwn(fields, name)) fail("UNKNOWN_FIELD", table + "." + name);
}

exports.complete = (table, { fields }, input) => {
  known(table, fields, input);
  const record = {};
  for (const [name, field] of Object.entries(fields)) {
    const value = input[name] === undefined ? field.default ?? null : input[name];
    check(table, name, field, value);
    record[name] = value;
  }
  return structuredClone(record);
};

exports.change = (table, { key, fields }, before, changes) => {
  known(table, fields, changes);
  if (changes[key] !== undefined && changes[key] !== before[key]) fail("KEY_CHANGE", table + "." + key);
  const record = { ...before };
  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    check(table, name, fields[name], value);
    record[name] = value;
  }
  return structuredClone(record);
};

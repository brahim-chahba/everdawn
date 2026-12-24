const { isDeepStrictEqual } = require("node:util");
const { checkRefs, checkUnique, planRemoval } = require("./constraints.js");
const { fail } = require("./errors.js");
const { createEvents } = require("./events.js");
const { select } = require("./query.js");
const { change, complete } = require("./records.js");
const { createTransactions } = require("./transactions.js");

exports.createStore = (schema) => {
  const tables = new Map(Object.keys(schema).map((name) => [name, new Map()]));
  const events = createEvents();
  const transactions = createTransactions(tables, events.publish);
  const rowsOf = (table) => tables.get(table) ?? fail("NO_TABLE", table);

  const save = (table, record, before) => {
    const definition = schema[table];
    const rows = rowsOf(table);
    checkUnique(table, definition, rows, record);
    const key = record[definition.key];
    rows.set(key, record);
    checkRefs(table, definition, record, rowsOf);
    if (!isDeepStrictEqual(before, record)) transactions.record({ type: before ? "update" : "insert", table, key, before, after: record });
    return structuredClone(record);
  };

  const update = (table, key, changes) => {
    const before = rowsOf(table).get(key) ?? fail("NOT_FOUND", table + " " + key);
    return save(table, change(table, schema[table], before, changes), before);
  };

  return {
    insert: (table, input) => transactions.run(() => {
      const rows = rowsOf(table);
      const record = complete(table, schema[table], input);
      if (rows.has(record[schema[table].key])) fail("DUPLICATE", table + " " + record[schema[table].key]);
      return save(table, record, null);
    }),
    update: (table, key, changes) => transactions.run(() => update(table, key, changes)),
    get: (table, key) => structuredClone(rowsOf(table).get(key) ?? null),
    remove: (table, key) => transactions.run(() => {
      if (!rowsOf(table).has(key)) return false;
      const { removed, cleared } = planRemoval(schema, rowsOf, table, key);
      for (const item of cleared) update(item.table, item.key, { [item.field]: null });
      for (const item of removed) {
        const before = rowsOf(item.table).get(item.key);
        rowsOf(item.table).delete(item.key);
        transactions.record({ type: "remove", table: item.table, key: item.key, before, after: null });
      }
      return true;
    }),
    find: (table, query) => structuredClone(select([...rowsOf(table).values()], query)),
    transaction: (fn) => transactions.run(fn),
    on: events.on,
  };
};

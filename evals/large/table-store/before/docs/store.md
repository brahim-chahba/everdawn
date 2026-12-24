# Table store

createStore(schema) keeps records in memory. schema maps a table name to { key, fields }. key names the key field. A field is { type, optional, default, unique, ref, onDelete }.

## Records

- type is "string", "number", "boolean" or "list". A number must be finite. A list holds anything.
- insert(table, record) adds a record and returns it. An unknown field throws UNKNOWN_FIELD, a value of the wrong type throws TYPE, a missing field throws MISSING, a used key throws DUPLICATE.
- A missing field gets its default. Without a default, an optional field is stored as null. null given for an optional field is stored as null, also if there is a default; null for any other field throws MISSING.
- update(table, key, changes) changes only the given fields, under the same rules, and returns the record. Defaults are not applied again. Changing the key throws KEY_CHANGE; giving the key it already has is allowed.
- get(table, key) returns the record or null. remove(table, key) returns true, or false if there is no such record.
- Records going in and coming out are copies, at every depth. Nothing the caller does to them changes the store. The same holds for defaults.
- update and get find a record by its exact key: 1 and "1" are different keys. update of a missing record throws NOT_FOUND. An unknown table throws NO_TABLE everywhere.

## Unique fields and references

- Two records cannot have the same value in a unique field (DUPLICATE). null never conflicts.
- A field with ref: "table" holds a key of that table or null. Any other value throws BAD_REF.
- onDelete says what happens to a record when the record it refers to is removed: "restrict" (the default) forbids the removal with IN_USE, "cascade" removes it too, "clear" sets the field to null.
- A removal happens completely or not at all. A record that is itself removed by the same removal never restricts it. Records may refer to each other in a circle.

## Queries

- find(table, { where, sort, limit, offset }) returns records. Without sort they come in the order in which they were inserted; an update does not move a record.
- where maps fields to a value or to conditions { gt, gte, lt, lte, in, not }. All of them must hold. null is only equal to null, and never greater or smaller than anything. not: value keeps every record whose value is different, also null.
- sort is a field or a list of fields; "-field" sorts descending. null comes last in both directions. Records that are equal in every sort field keep their inserted order.
- offset skips records and limit is the largest number of records returned; limit 0 returns none.

## Transactions and events

- transaction(fn) runs fn and returns its result. If fn throws, every change made since the transaction began is undone and the error is passed on.
- Transactions can be nested. If an inner one fails and the outer one catches the error, only the changes of the inner one are undone.
- on(listener) registers a listener for changes; it returns a function that removes it. A change is { type, table, key, before, after }: type is "insert", "update" or "remove", and before or after is null where there is none.
- Listeners are called after the outermost transaction has succeeded, in the order of the changes. Changes that were undone are never reported. An update that changes nothing is not reported.
- An error in a listener is ignored: the change stays and the other listeners are still called.

# Merging two versions of a document

`merge(base, ours, theirs)` in src/merge.js merges two versions that both started from `base`. It returns `{ result, conflicts }`. Documents are plain JSON values.

## Changes

- Two values are equal if they have the same content. The order of the keys of an object does not matter; the order of a list does.
- If only one side changed a value, the result has that side's value. If both made the same change, the result has it, without a conflict. Removing a key is a change, and so is adding one.
- If both sides changed a value in different ways and both values are objects, they are merged key by key with these same rules. If the base value is not an object, it counts as an empty object.
- If both sides changed a value in different ways and both values are lists of records, they are merged record by record, see below. If the base value is not a list of records, it counts as an empty list.
- Anything else that both sides changed in different ways is a conflict.

## Conflicts

- In a conflict the result has our value. If one side removed the value and the other changed it, the result has the changed value, whichever side that is.
- `conflicts` has one entry `{ path, base, ours, theirs }` for each conflict. `path` is the list of keys that leads to the value; for a record it has the id of the record. A version in which the value does not exist is left out of the entry.
- The entries are sorted by `JSON.stringify(path)`, compared by code units.

## Lists of records

A list of records is a list in which every item is an object with a string `id`, and no id occurs twice. An empty list is one too. Records with the same id are the same record: they are merged like the values of a key, so a record can be added, removed and changed.

The order of the merged list:

- One side leads. That is our side, unless their side moved records and ours did not. A side moved records if the records it still has from the base are in a different order than in the base.
- The records of the leading side that are in the result come first, in its order.
- Then every other record of the result is put in, in the order of the other side: directly after the nearest record before it in the other side's list that is already in the result, or at the start if there is none.

## Results

- The keys of a merged object are those of our side in our order, then the others in their order.
- The inputs are never changed, and nothing in the returned value is shared with them, or between `result` and `conflicts`.
- Every string can be a key, `__proto__` and `constructor` included.

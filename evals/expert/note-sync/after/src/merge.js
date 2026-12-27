const MISSING = Symbol("missing");
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const get = (object, key) => (Object.hasOwn(object, key) ? object[key] : MISSING);
const set = (object, key, value) => Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });

function equal(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => equal(item, b[index]));
  if (isObject(a) && isObject(b)) return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]));
  return a === b;
}

function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (!isObject(value)) return value;
  const result = {};
  for (const key of Object.keys(value)) set(result, key, copy(value[key]));
  return result;
}

const isRecords = (value) => Array.isArray(value) && value.every((item) => isObject(item) && typeof get(item, "id") === "string") && new Set(value.map((item) => item.id)).size === value.length;

function mergeRecords(base, ours, theirs, path, conflicts) {
  const [inBase, inOurs, inTheirs] = [base, ours, theirs].map((list) => new Map(list.map((item) => [item.id, item])));
  const at = (map, id) => (map.has(id) ? map.get(id) : MISSING);
  const merged = new Map();
  for (const id of new Set([...inOurs.keys(), ...inTheirs.keys()])) {
    const value = mergeValue(at(inBase, id), at(inOurs, id), at(inTheirs, id), [...path, id], conflicts);
    if (value !== MISSING) merged.set(id, value);
  }
  const moved = (side) => {
    const now = [...side.keys()].filter((id) => inBase.has(id));
    const before = [...inBase.keys()].filter((id) => side.has(id));
    return now.some((id, index) => id !== before[index]);
  };
  const [leading, other] = moved(inTheirs) && !moved(inOurs) ? [inTheirs, inOurs] : [inOurs, inTheirs];
  const order = [...leading.keys()].filter((id) => merged.has(id));
  let previous = -1;
  for (const id of other.keys()) {
    if (!merged.has(id)) continue;
    const index = order.indexOf(id);
    if (index >= 0) previous = index;
    else order.splice(previous += 1, 0, id);
  }
  return order.map((id) => merged.get(id));
}

function mergeValue(base, ours, theirs, path, conflicts) {
  if (equal(ours, theirs) || equal(base, theirs)) return copy(ours);
  if (equal(base, ours)) return copy(theirs);
  if (isObject(ours) && isObject(theirs)) {
    const start = isObject(base) ? base : {};
    const result = {};
    for (const key of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
      const value = mergeValue(get(start, key), get(ours, key), get(theirs, key), [...path, key], conflicts);
      if (value !== MISSING) set(result, key, value);
    }
    return result;
  }
  if (isRecords(ours) && isRecords(theirs)) return mergeRecords(isRecords(base) ? base : [], ours, theirs, path, conflicts);
  const entry = { path };
  for (const [name, value] of [["base", base], ["ours", ours], ["theirs", theirs]]) if (value !== MISSING) entry[name] = copy(value);
  conflicts.push(entry);
  return copy(ours === MISSING ? theirs : ours);
}

exports.merge = (base, ours, theirs) => {
  const conflicts = [];
  const result = mergeValue(base, ours, theirs, [], conflicts);
  const name = new Map(conflicts.map((entry) => [entry, JSON.stringify(entry.path)]));
  conflicts.sort((a, b) => (name.get(a) < name.get(b) ? -1 : 1));
  return { result, conflicts };
};

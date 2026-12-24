exports.isTrue = (value) => !(value === false || value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0));

const toText = (value) => {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(toText).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
};
exports.toText = toText;

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
exports.escape = (text) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]);

const own = (value, name) => (value !== null && value !== undefined && Object.hasOwn(Object(value), name) ? value[name] ?? null : null);
exports.own = own;

exports.FILTERS = {
  upper: (value) => toText(value).toUpperCase(),
  lower: (value) => toText(value).toLowerCase(),
  join: (value, separator) => (Array.isArray(value) ? value.map(toText).join(toText(separator)) : value),
  default: (value, other) => (exports.isTrue(value) ? value : other),
  count: (value) => (Array.isArray(value) || typeof value === "string" ? value.length : 0),
};

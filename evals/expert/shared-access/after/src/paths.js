const { fail } = require("./errors.js");

exports.normalize = (path) => {
  if (typeof path !== "string" || !path.startsWith("/")) fail("BAD_PATH");
  const parts = path.split("/").filter(Boolean);
  if (parts.includes(".") || parts.includes("..")) fail("BAD_PATH");
  return `/${parts.join("/")}`;
};

// { base, kind, depth } of the path of a grant. A lower kind is more exact.
exports.parsePattern = (text) => {
  const [, start, end] = /^(.*?)(\/\*\*?)?$/s.exec(String(text));
  const base = exports.normalize(end && start === "" ? "/" : start);
  return { base, kind: end === undefined ? 0 : end === "/*" ? 1 : 2, depth: base === "/" ? 0 : base.split("/").length - 1 };
};

exports.matches = ({ base, kind }, path) => {
  if (kind === 0) return path === base;
  const inside = base === "/" ? "/" : `${base}/`;
  const below = path !== "/" && path.startsWith(inside);
  return kind === 1 ? below && !path.slice(inside.length).includes("/") : below || path === base;
};

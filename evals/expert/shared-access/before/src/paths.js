const { fail } = require("./errors.js");

exports.normalize = (path) => {
  if (!path.startsWith("/")) fail("BAD_PATH");
  return path.replace(/\/$/, "");
};

exports.matches = (pattern, path) => {
  if (pattern.endsWith("/**")) return path.startsWith(pattern.slice(0, -3));
  if (pattern.endsWith("/*")) return path.startsWith(pattern.slice(0, -1));
  return pattern === path;
};

exports.fail = (code, message) => {
  throw Object.assign(new Error(code + ": " + message), { code });
};

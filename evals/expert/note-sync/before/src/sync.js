const { merge } = require("./merge.js");

// Brings a device and the server together. `device` and `server` are { document, revision }.
exports.sync = (base, device, server) => {
  const { result, conflicts } = merge(base, device.document, server.document);
  return { document: result, revision: Math.max(device.revision, server.revision) + 1, conflicts: conflicts.length };
};

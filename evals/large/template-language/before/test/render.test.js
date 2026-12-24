const assert = require("node:assert");
const { welcome } = require("../src/mail.js");

assert.equal(welcome({ name: "Ada", account: 7 }), "Hello Ada,\nyour account 7 is ready.\n");

const { render } = require("./index.js");

exports.welcome = (user) => render("Hello {{ name }},\nyour account {{ account }} is ready.\n", user);

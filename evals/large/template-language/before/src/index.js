exports.render = (template, data) => template.replace(/\{\{ *(\w+) *\}\}/g, (_match, name) => String(data[name] ?? ""));

// Minutes since 1970-01-01T00:00, which make arithmetic easy.
exports.parseTime = (text) => Date.parse(text + "Z") / 60000;
exports.formatTime = (minutes) => new Date(minutes * 60000).toISOString().slice(0, 16);

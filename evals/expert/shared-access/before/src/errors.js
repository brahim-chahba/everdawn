exports.fail = (code) => { throw Object.assign(new Error(code), { code }); };

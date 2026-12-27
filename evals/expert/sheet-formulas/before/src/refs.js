// Moves the names of cells in a formula from `row` on by `count` rows.
exports.shift = (text, row, count) => text.replace(/([A-Z])(\d+)/g, (name, column, number) => (Number(number) > row ? column + (Number(number) + count) : name));

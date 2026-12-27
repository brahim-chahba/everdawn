const { calculate } = require("./formula.js");
const { shift } = require("./refs.js");

exports.createSheet = () => {
  let cells = {};

  function value(cell) {
    const text = cells[cell];
    if (text === undefined) return null;
    if (text.startsWith("=")) return calculate(text, value);
    return Number.isNaN(Number(text)) ? text : Number(text);
  }

  function move(row, count) {
    const moved = {};
    for (const [cell, text] of Object.entries(cells)) moved[shift(cell, row - 1, count)] = text.startsWith("=") ? shift(text, row, count) : text;
    cells = moved;
  }

  return {
    set(cell, text) { cells[cell] = text; },
    text: (cell) => cells[cell] ?? "",
    value,
    insertRows: (row, count) => move(row, count),
    deleteRows: (row, count) => move(row, -count),
    copy(from, to) { cells[to] = cells[from]; },
  };
};

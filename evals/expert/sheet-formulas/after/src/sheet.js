const { calculate, read } = require("./formula.js");
const { moveCopy, moveRows, movedRow, nameOf, parseCell } = require("./refs.js");

const keyOf = ({ column, row }) => row * 26 + column;

exports.createSheet = () => {
  let cells = new Map(); // key -> { column, row, text, formula }
  let values; // key -> value, until something changes

  const at = (name) => {
    const cell = typeof name === "string" && !name.includes("$") ? parseCell(name) : undefined;
    if (!cell) throw Object.assign(new Error("BAD_CELL"), { code: "BAD_CELL" });
    return cell;
  };

  function put({ column, row }, text) {
    if (text === "") cells.delete(keyOf({ column, row }));
    else cells.set(keyOf({ column, row }), { column, row, text, formula: text.startsWith("=") ? read(text) : undefined });
    values = undefined;
  }

  function* keysOf(from, to) {
    const [top, bottom] = [Math.min(from.row, to.row), Math.max(from.row, to.row)];
    const [left, right] = [Math.min(from.column, to.column), Math.max(from.column, to.column)];
    for (let row = top; row <= bottom; row += 1) for (let column = left; column <= right; column += 1) yield row * 26 + column;
  }

  function* needs(key) {
    for (const { from, to } of cells.get(key).formula?.references ?? []) for (const other of to ? keysOf(from, to) : [keyOf(from)]) if (cells.has(other)) yield other;
  }

  function own(key) {
    const { text, formula } = cells.get(key);
    if (!text.startsWith("=")) return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
    if (!formula) return { error: "#SYNTAX!" };
    return calculate(formula.tree, (cell) => values.get(keyOf(cell)) ?? null, function* (from, to) { for (const other of keysOf(from, to)) yield values.get(other) ?? null; });
  }

  // Tarjan's search for circles, with its own stack: chains can be thousands of cells long. A cell is
  // calculated when it is complete, which is after everything it needs.
  function calculateAll(start) {
    const number = new Map();
    const low = new Map();
    const open = [];
    const waiting = new Set();
    const enter = (key) => { number.set(key, number.size); low.set(key, number.get(key)); open.push(key); waiting.add(key); return { key, others: needs(key), itself: false }; };
    const work = [enter(start)];
    while (work.length > 0) {
      const now = work.at(-1);
      const { value: other, done } = now.others.next();
      if (!done) {
        if (other === now.key) now.itself = true;
        if (values.has(other)) continue;
        if (!number.has(other)) work.push(enter(other));
        else if (waiting.has(other)) low.set(now.key, Math.min(low.get(now.key), number.get(other)));
        continue;
      }
      work.pop();
      const above = work.at(-1);
      if (above) low.set(above.key, Math.min(low.get(above.key), low.get(now.key)));
      if (low.get(now.key) !== number.get(now.key)) continue;
      const circle = open.splice(open.lastIndexOf(now.key));
      for (const key of circle) waiting.delete(key);
      if (circle.length > 1 || now.itself) for (const key of circle) values.set(key, { error: "#CYCLE!" });
      else values.set(now.key, own(now.key));
    }
  }

  function move(row, count) {
    const old = cells;
    cells = new Map();
    for (const cell of old.values()) {
      const target = movedRow(cell.row, row, count);
      if (target !== undefined) put({ column: cell.column, row: target }, cell.formula ? moveRows(cell.text, cell.formula.references, row, count) : cell.text);
    }
    values = undefined;
  }

  return {
    set: (name, text) => put(at(name), text),
    text: (name) => cells.get(keyOf(at(name)))?.text ?? "",
    value(name) {
      const key = keyOf(at(name));
      if (!cells.has(key)) return null;
      values ??= new Map();
      if (!values.has(key)) calculateAll(key);
      const value = values.get(key);
      return typeof value === "object" ? { ...value } : value;
    },
    insertRows: (row, count) => move(row, count),
    deleteRows: (row, count) => move(row, -count),
    copy(from, to) {
      const [source, target] = [at(from), at(to)];
      const cell = cells.get(keyOf(source));
      put(target, cell?.formula ? moveCopy(cell.text, cell.formula.references, target.column - source.column, target.row - source.row) : cell?.text ?? "");
    },
  };
};

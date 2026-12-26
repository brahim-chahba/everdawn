const LAST_ROW = 9999;
const LAST_COLUMN = 25;

// "$b$2" -> { column: 1, row: 2, fixedColumn: true, fixedRow: true }, or undefined if there is no such cell.
exports.parseCell = (name) => {
  const match = /^(\$?)([a-z])(\$?)([1-9]\d{0,3})$/i.exec(name);
  return match ? { column: match[2].toUpperCase().charCodeAt(0) - 65, row: Number(match[4]), fixedColumn: match[1] === "$", fixedRow: match[3] === "$" } : undefined;
};

const nameOf = (exports.nameOf = ({ column, row, fixedColumn, fixedRow }) => `${fixedColumn ? "$" : ""}${String.fromCharCode(65 + column)}${fixedRow ? "$" : ""}${row}`);
const inSheet = ({ column, row }) => column >= 0 && column <= LAST_COLUMN && row >= 1 && row <= LAST_ROW;
const written = (cell, old, text) => (cell.row === old.row && cell.column === old.column ? text : nameOf(cell));

// `change` gets the parts of a name or range ({ text, from, to }) and returns the new cells, or undefined for #REF!.
function rewrite(text, references, change) {
  let result = "";
  let end = 0;
  for (const reference of references) {
    const cells = change(reference);
    const changed = !cells ? "#REF!" : reference.to === undefined ? written(cells[0], reference.from, text.slice(reference.start, reference.fromEnd))
      : written(cells[0], reference.from, text.slice(reference.start, reference.fromEnd)) + text.slice(reference.fromEnd, reference.toStart) + written(cells[1], reference.to, text.slice(reference.toStart, reference.end));
    result += text.slice(end, reference.start) + changed;
    end = reference.end;
  }
  return result + text.slice(end);
}

// The new row of a cell after rows were inserted (count > 0) or deleted (count < 0) at `at`, or undefined.
const movedRow = (exports.movedRow = (row, at, count) => {
  if (row < at) return row;
  if (count < 0 && row < at - count) return undefined;
  return row + count <= LAST_ROW ? row + count : undefined;
});

exports.moveRows = (text, references, at, count) => rewrite(text, references, ({ from, to }) => {
  if (to === undefined) {
    const row = movedRow(from.row, at, count);
    return row === undefined ? undefined : [{ ...from, row }];
  }
  const [top, bottom] = from.row <= to.row ? [from.row, to.row] : [to.row, from.row];
  const first = movedRow(top, at, count) ?? (count < 0 ? at : undefined);
  const last = movedRow(bottom, at, count) ?? (count < 0 ? at - 1 : LAST_ROW);
  if (first === undefined || first > last) return undefined;
  return from.row <= to.row ? [{ ...from, row: first }, { ...to, row: last }] : [{ ...from, row: last }, { ...to, row: first }];
});

exports.moveCopy = (text, references, columns, rows) => rewrite(text, references, ({ from, to }) => {
  const cells = [from, to].filter(Boolean).map((cell) => ({ ...cell, column: cell.column + (cell.fixedColumn ? 0 : columns), row: cell.row + (cell.fixedRow ? 0 : rows) }));
  return cells.every(inSheet) ? cells : undefined;
});

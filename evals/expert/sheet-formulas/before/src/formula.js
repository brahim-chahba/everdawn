// Calculates a formula. `valueOf` gives the value of a cell.
exports.calculate = (text, valueOf) => {
  let at = 0;
  const source = text.slice(1).replace(/\s/g, "");
  const take = (pattern) => { const match = pattern.exec(source.slice(at)); if (match) at += match[0].length; return match; };

  function range(from, to) {
    const values = [];
    for (let column = from.charCodeAt(0); column <= to.charCodeAt(0); column += 1) for (let row = Number(from.slice(1)); row <= Number(to.slice(1)); row += 1) values.push(valueOf(String.fromCharCode(column) + row));
    return values;
  }

  function atom() {
    let match = take(/^\d+(\.\d+)?/);
    if (match) return Number(match[0]);
    match = take(/^([A-Z]+)\(/);
    if (match) {
      const values = [];
      do { const cells = take(/^([A-Z]\d+):([A-Z]\d+)/); if (cells) values.push(...range(cells[1], cells[2])); else values.push(sum()); } while (take(/^,/));
      take(/^\)/);
      if (match[1] === "SUM") return values.reduce((a, b) => a + b, 0);
      if (match[1] === "MAX") return Math.max(...values);
      if (match[1] === "MIN") return Math.min(...values);
      return { error: "#NAME?" };
    }
    match = take(/^[A-Z]\d+/);
    if (match) return valueOf(match[0]);
    if (take(/^\(/)) { const value = sum(); take(/^\)/); return value; }
    return { error: "#SYNTAX!" };
  }

  function product() { let value = atom(); for (let match; (match = take(/^[*/]/));) value = match[0] === "*" ? value * atom() : value / atom(); return value; }
  function sum() { let value = product(); for (let match; (match = take(/^[+-]/));) value = match[0] === "+" ? value + product() : value - product(); return value; }
  return sum();
};

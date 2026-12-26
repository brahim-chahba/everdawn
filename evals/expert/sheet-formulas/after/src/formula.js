const { parseCell } = require("./refs.js");

const error = (code) => ({ error: code });
const isError = (value) => value !== null && typeof value === "object";
const FUNCTIONS = { SUM: [1, Infinity], COUNT: [1, Infinity], MIN: [1, Infinity], MAX: [1, Infinity], IF: [2, 3], IFERROR: [2, 2] };
const TAKES_RANGE = new Set(["SUM", "COUNT", "MIN", "MAX"]);
const LEVELS = [["=", "<>", "<", "<=", ">", ">="], ["&"], ["+", "-"], ["*", "/"]];

function split(text) {
  const parts = [];
  const pattern = /\s+|(?<number>\d+(?:\.\d+)?(?![\w.$]))|"(?<string>(?:[^"]|"")*)"|(?<ref>#REF!)|(?<word>[$\w]+)|(?<sign><>|<=|>=|[-+*/^&=<>(),:])/gy;
  let end = 1;
  pattern.lastIndex = 1;
  for (let match; (match = pattern.exec(text));) {
    const kind = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
    if (kind) parts.push({ kind, text: match.groups[kind], start: match.index, end: pattern.lastIndex });
    end = pattern.lastIndex;
  }
  if (end !== text.length) throw new SyntaxError("unknown part");
  return parts;
}

// Reads a formula: { tree, references }, or undefined if it cannot be read.
exports.read = (text) => {
  try {
    const parts = split(text);
    const references = [];
    let at = 0;
    const next = (sign) => parts[at]?.kind === "sign" && parts[at].text === sign;
    const skip = (sign) => next(sign) && Boolean(at += 1);
    const need = (sign) => { if (!skip(sign)) throw new SyntaxError(`${sign} expected`); };
    const cell = () => {
      const part = parts[at];
      const found = part?.kind === "word" ? parseCell(part.text) : undefined;
      if (!found) throw new SyntaxError("cell expected");
      at += 1;
      return { found, part };
    };

    function reference(rangeAllowed) {
      const first = cell();
      if (!skip(":")) {
        references.push({ from: first.found, start: first.part.start, fromEnd: first.part.end, end: first.part.end });
        return { type: "cell", cell: first.found };
      }
      if (!rangeAllowed) throw new SyntaxError("no range here");
      const last = cell();
      references.push({ from: first.found, to: last.found, start: first.part.start, fromEnd: first.part.end, toStart: last.part.start, end: last.part.end });
      return { type: "range", from: first.found, to: last.found };
    }

    function argument(rangeAllowed) {
      if (rangeAllowed && parts[at]?.kind === "word" && parts[at + 1]?.text === ":" && parts[at + 1].kind === "sign") return reference(true);
      return level(0);
    }

    function atom() {
      const part = parts[at];
      if (skip("(")) { const inner = level(0); need(")"); return inner; }
      if (!part || part.kind === "sign") throw new SyntaxError("value expected");
      if (part.kind === "number") { at += 1; return { type: "value", value: Number(part.text) }; }
      if (part.kind === "string") { at += 1; return { type: "value", value: part.text.replaceAll('""', '"') }; }
      if (part.kind === "ref") { at += 1; return { type: "value", value: error("#REF!") }; }
      const name = part.text.toUpperCase();
      if (parts[at + 1]?.kind === "sign" && parts[at + 1].text === "(") {
        if (!/^[A-Z_]\w*$/.test(name)) throw new SyntaxError("bad name");
        at += 2;
        const list = [];
        if (!next(")")) do list.push(argument(TAKES_RANGE.has(name) || !Object.hasOwn(FUNCTIONS, name))); while (skip(","));
        need(")");
        if (Object.hasOwn(FUNCTIONS, name) && (list.length < FUNCTIONS[name][0] || list.length > FUNCTIONS[name][1])) throw new SyntaxError("arguments");
        return { type: "call", name, list };
      }
      if (name === "TRUE" || name === "FALSE") { at += 1; return { type: "value", value: name === "TRUE" }; }
      return reference(false);
    }

    function power() {
      const base = atom();
      return skip("^") ? { type: "operator", sign: "^", left: base, right: negative() } : base;
    }
    function negative() { return skip("-") ? { type: "minus", inner: negative() } : power(); }
    function level(index) {
      if (index === LEVELS.length) return negative();
      let left = level(index + 1);
      while (parts[at]?.kind === "sign" && LEVELS[index].includes(parts[at].text)) {
        const sign = parts[at].text;
        at += 1;
        left = { type: "operator", sign, left, right: level(index + 1) };
      }
      return left;
    }

    const tree = level(0);
    if (at !== parts.length) throw new SyntaxError("end expected");
    return { tree, references };
  } catch (problem) {
    if (problem instanceof SyntaxError) return undefined;
    throw problem;
  }
};

const toNumber = (value) => (isError(value) ? value : typeof value === "string" ? error("#VALUE!") : Number(value));
const finite = (value) => (Number.isFinite(value) ? value : error("#NUM!"));
const kindOf = (value) => ["number", "string", "boolean"].indexOf(typeof value);
const EMPTY = { number: 0, string: "", boolean: false };
const toText = (value) => (value === null ? "" : typeof value === "boolean" ? String(value).toUpperCase() : String(value));

function compare(a, b) {
  if (a === null && b === null) return 0;
  const [left, right] = [a ?? EMPTY[typeof b], b ?? EMPTY[typeof a]];
  if (kindOf(left) !== kindOf(right)) return kindOf(left) - kindOf(right);
  return left < right ? -1 : left > right ? 1 : 0;
}

function operate(sign, a, b) {
  if (isError(a)) return a;
  if (isError(b)) return b;
  if (sign === "&") return toText(a) + toText(b);
  if (LEVELS[0].includes(sign)) {
    const order = compare(a, b);
    return { "=": order === 0, "<>": order !== 0, "<": order < 0, "<=": order <= 0, ">": order > 0, ">=": order >= 0 }[sign];
  }
  const [left, right] = [toNumber(a), toNumber(b)];
  if (isError(left)) return left;
  if (isError(right)) return right;
  if (sign === "/" && right === 0) return error("#DIV/0!");
  return finite({ "+": left + right, "-": left - right, "*": left * right, "/": left / right, "^": left ** right }[sign]);
}

// Calculates a tree. `valueOf(column, row)` gives the value of a cell, `rangeOf(from, to)` those of a range.
exports.calculate = (tree, valueOf, rangeOf) => {
  function run(node) {
    if (node.type === "value") return node.value;
    if (node.type === "cell") return valueOf(node.cell);
    if (node.type === "minus") { const value = toNumber(run(node.inner)); return isError(value) ? value : -value; }
    if (node.type === "operator") return operate(node.sign, run(node.left), run(node.right));
    if (node.name === "IF") {
      const condition = toNumber(run(node.list[0]));
      if (isError(condition)) return condition;
      return condition !== 0 ? run(node.list[1]) ?? 0 : node.list[2] ? run(node.list[2]) ?? 0 : false;
    }
    if (node.name === "IFERROR") { const value = run(node.list[0]) ?? 0; return isError(value) ? run(node.list[1]) ?? 0 : value; }
    if (!Object.hasOwn(FUNCTIONS, node.name)) return error("#NAME?");
    const numbers = [];
    for (const item of node.list) {
      for (const value of item.type === "range" ? rangeOf(item.from, item.to) : [toNumber(run(item))]) {
        if (isError(value)) return value;
        if (typeof value === "number") numbers.push(value);
      }
    }
    if (node.name === "COUNT") return numbers.length;
    if (node.name === "SUM") return finite(numbers.reduce((a, b) => a + b, 0));
    return numbers.length === 0 ? 0 : numbers.reduce((a, b) => (node.name === "MIN" ? Math.min(a, b) : Math.max(a, b)));
  }
  return run(tree) ?? 0;
};

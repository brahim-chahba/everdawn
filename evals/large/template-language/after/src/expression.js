const TOKEN = /\s*(?:(-?\d+(?:\.\d+)?)|("[^"]*"|'[^']*')|([A-Za-z_$][\w$]*(?:\.(?:[A-Za-z_$][\w$]*|\d+))*)|(==|!=|<=|>=|[<>()|:,]))/y;
const CONSTANTS = { true: true, false: false, null: null };
const RESERVED = new Set(["true", "false", "null", "not", "and", "or"]);

exports.isName = (text) => /^[A-Za-z_$][\w$]*$/.test(text) && !RESERVED.has(text);

function lex(text, fail) {
  const tokens = [];
  const source = text.trimEnd();
  TOKEN.lastIndex = 0;
  let at = 0;
  while (at < source.length) {
    TOKEN.lastIndex = at;
    const match = TOKEN.exec(source);
    if (!match) fail("Unexpected text: " + source.slice(at).trim());
    const [, number, quoted, word, symbol] = match;
    if (number !== undefined) tokens.push({ literal: Number(number) });
    else if (quoted !== undefined) tokens.push({ literal: quoted.slice(1, -1) });
    else if (word !== undefined && Object.hasOwn(CONSTANTS, word)) tokens.push({ literal: CONSTANTS[word] });
    else if (word !== undefined && RESERVED.has(word)) tokens.push({ symbol: word });
    else if (word !== undefined) tokens.push({ path: word.split(".") });
    else tokens.push({ symbol });
    at = TOKEN.lastIndex;
  }
  return tokens;
}

// expression = logic { "|" filter }; logic = operand { ("and" | "or") operand }, left to right.
exports.parseExpression = (text, fail) => {
  const tokens = lex(text, fail);
  let at = 0;
  const is = (symbol) => tokens[at]?.symbol === symbol;
  const take = (symbol) => is(symbol) && Boolean((at += 1));

  const simple = () => {
    const token = tokens[at];
    if (!token || token.symbol) fail("Value expected");
    at += 1;
    return token.path ? { type: "path", path: token.path } : { type: "literal", value: token.literal };
  };
  const primary = () => {
    if (!take("(")) return simple();
    const inner = logic();
    if (!take(")")) fail('")" expected');
    return inner;
  };
  const operand = () => {
    if (take("not")) return { type: "not", value: operand() };
    const left = primary();
    const operator = tokens[at]?.symbol;
    if (!["==", "!=", "<", "<=", ">", ">="].includes(operator)) return left;
    at += 1;
    return { type: "compare", operator, left, right: primary() };
  };
  const logic = () => {
    let left = operand();
    while (is("and") || is("or")) {
      const type = tokens[at].symbol;
      at += 1;
      left = { type, left, right: operand() };
    }
    return left;
  };

  let result = logic();
  while (take("|")) {
    const name = tokens[at]?.path;
    if (name?.length !== 1) fail("Filter name expected");
    at += 1;
    const args = [];
    if (take(":")) do args.push(simple()); while (take(","));
    result = { type: "filter", name: name[0], args, value: result };
  }
  if (at < tokens.length) fail("Unexpected text at the end");
  return result;
};

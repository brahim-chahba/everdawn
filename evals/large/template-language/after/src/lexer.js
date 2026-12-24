const { TemplateError } = require("./errors.js");

const CLOSE = { "{{{": "}}}", "{{": "}}", "{%": "%}", "{#": "#}" };

// End of the tag's content; quotes hide closing marks, except in comments.
function findClose(text, from, open) {
  let quote = null;
  for (let at = from; at < text.length; at += 1) {
    if (open !== "{#") {
      if (quote) { if (text[at] === quote) quote = null; continue; }
      if (text[at] === "'" || text[at] === '"') { quote = text[at]; continue; }
    }
    if (text.startsWith(CLOSE[open], at)) return at;
  }
  return -1;
}

exports.tokenize = (text, partial) => {
  const tokens = [];
  let at = 0;
  let trimNext = false;
  const addText = (end, trimEnd) => {
    let value = text.slice(at, end);
    if (trimNext) value = value.trimStart();
    if (trimEnd) value = value.trimEnd();
    if (value) tokens.push({ type: "text", value });
  };
  for (;;) {
    const found = /\{\{\{|\{\{|\{%|\{#/.exec(text.slice(at));
    if (!found) { addText(text.length, false); return tokens; }
    const start = at + found.index;
    const open = found[0];
    const before = text.slice(0, start).split("\n");
    const position = { line: before.length, column: before.at(-1).length + 1, partial };
    let from = start + open.length;
    const trimBefore = text[from] === "-";
    if (trimBefore) from += 1;
    const end = findClose(text, from, open);
    if (end < 0) throw new TemplateError("This tag is never closed", position);
    addText(start, trimBefore);
    trimNext = end > from && text[end - 1] === "-";
    const content = text.slice(from, trimNext ? end - 1 : end);
    if (open !== "{#") tokens.push({ type: open === "{%" ? "tag" : "output", raw: open === "{{{", content, position });
    at = end + CLOSE[open].length;
  }
};

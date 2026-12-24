import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

// Larger tasks: a small project each, with written rules spread over several documents and files. They
// live in folders: task.txt, before/ (what the agent gets), after/ (the files a correct solution
// changes) and accept.js (the hidden check). Everything checked is stated in the task or its documents.
const ROOT = path.join(import.meta.dirname, "large");

function readTree(directory) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return Object.fromEntries(files.map((entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(directory, file).split(path.sep).join("/"), readFileSync(file, "utf8")];
  }).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// The solution with one realistic mistake each, to test the checkers. `names` recognises a report about
// that mistake.
const FLAWS = {
  "shop-currencies": [
    { bug: "orders stored before currencies existed break the CSV", names: /undefined|stored|old(er)? order|legacy|without (a )?currency|missing currency|default/i, file: "src/export.js", from: "currencyOf(order)]", to: "order.currency]" },
    { bug: "KWD shipping is given in the wrong unit", names: /KWD/, file: "src/shipping.js", from: "{ cost: 1500, freeFrom: 15000 }", to: "{ cost: 150, freeFrom: 1500 }" },
    { bug: "a fixed coupon without a currency works in every currency", names: /coupon/i, file: "src/coupons.js", from: "if (currencyOf(coupon) !== currency)", to: "if (coupon.currency && coupon.currency !== currency)" },
    { bug: "the new error codes are missing in the documentation", names: /errors\.md|document/i, file: "docs/errors.md", from: "| CURRENCY_MISMATCH | a cart or a fixed coupon would mix currencies |\n| NO_SHIPPING | there is no shipping price for the currency of the order |\n", to: "" },
  ],
  "table-store": [
    { bug: "null comes first when sorting descending", names: /null/i, file: "src/query.js", from: "  if (x === null) return 1;\n  if (y === null) return -1;\n", to: "  if (x === null) return descending ? -1 : 1;\n  if (y === null) return descending ? 1 : -1;\n" },
    { bug: "undone changes of an inner transaction are still reported", names: /inner|nested|undone|rolled|report|event/i, file: "src/transactions.js", from: "changes.length = count;", to: "if (depth === 1) changes.length = count;" },
    { bug: "a removed record still restricts the removal", names: /restrict|IN_USE/i, file: "src/constraints.js", from: "restricting.find((item) => !isRemoved(item.table, item.key))", to: "restricting[0]" },
    { bug: "listeners receive the stored record itself", names: /copy|copies|clone|mutat|live|same object|reference/i, file: "src/events.js", from: "listener(structuredClone(change))", to: "listener(change)" },
  ],
  "template-language": [
    { bug: "and binds tighter than or", names: /precedence|left[- ]to[- ]right|left to right/i, file: "src/expression.js", from: "      left = { type, left, right: operand() };\n", to: "      let right = operand();\n      while (type === \"or\" && take(\"and\")) right = { type: \"and\", left: right, right: operand() };\n      left = { type, left, right };\n" },
    { bug: "a name set in a loop is still there after it", names: /set|scope|leak|gone after|innermost/i, file: "src/render.js", from: "scope.names[node.target] = value(node.value);", to: "{ let top = scope; while (top.parent) top = top.parent; top.names[node.target] = value(node.value); }" },
    { bug: "0 counts as false", names: /\b0\b|zero/i, file: "src/values.js", from: "value === \"\" ||", to: "value === \"\" || value === 0 ||" },
    { bug: "inherited names such as constructor count as filters", names: /constructor|prototype|inherit|toString|unknown filter/i, file: "src/render.js", from: "own(FILTERS, node.name)", to: "FILTERS[node.name]" },
  ],
  "work-calendar": [
    { bug: "a deadline reached exactly when a pause begins is moved", names: /pause/i, file: "src/deadlines.js", from: "before >= left", to: "before > left" },
    { bug: "a yearly exception wins a tie against a dated one", names: /yearly/i, file: "src/calendar.js", from: "a.yearly - b.yearly", to: "b.yearly - a.yearly" },
    { bug: "escalations are rounded down", names: /round|ceil|floor/i, file: "src/deadlines.js", from: "Math.ceil", to: "Math.floor" },
    { bug: "an own exception loses against a shorter one of the parent", names: /parent/i, file: "src/calendar.js", from: "  const exceptionFor = (day) => special.find((item) => item.covers(day))?.spans ?? parent?.exceptionFor(day);", to: "  const exceptionFor = (day) => parent?.exceptionFor(day) ?? special.find((item) => item.covers(day))?.spans;" },
  ],
};

export const LARGE = readdirSync(ROOT).sort().map((name) => {
  const directory = path.join(ROOT, name);
  const files = readTree(path.join(directory, "before"));
  const solution = Object.fromEntries(Object.entries(readTree(path.join(directory, "after"))).filter(([file, text]) => files[file] !== text));
  return {
    id: `large-${name}`,
    task: readFileSync(path.join(directory, "task.txt"), "utf8").trim(),
    maxSteps: 40,
    files,
    accept: readFileSync(path.join(directory, "accept.js"), "utf8"),
    solution,
    flawed: FLAWS[name].map(({ bug, names, file, from, to }) => {
      const text = solution[file] ?? files[file];
      if (text.split(from).length !== 2) throw new Error(`Flaw does not apply: ${name}: ${bug}`);
      return { bug, names, files: { ...solution, [file]: text.replace(from, () => to) } };
    }),
  };
});

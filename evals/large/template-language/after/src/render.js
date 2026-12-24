const { TemplateError } = require("./errors.js");
const { parse } = require("./parser.js");
const { FILTERS, escape, isTrue, own, toText } = require("./values.js");

// A scope holds the names set at one level; the outermost one has the caller's data behind it.
const child = (parent, names = {}) => ({ names: Object.assign(Object.create(null), names), parent });

function lookup(scope, name) {
  for (let level = scope; level; level = level.parent) {
    if (Object.hasOwn(level.names, name)) return level.names[name];
    if (!level.parent) return own(level.data, name);
  }
  return null;
}

function compare(operator, left, right) {
  const [a, b] = [left ?? null, right ?? null];
  if (operator === "==") return a === b;
  if (operator === "!=") return a !== b;
  if (typeof a !== typeof b || !["number", "string"].includes(typeof a)) return false;
  return { "<": a < b, "<=": a <= b, ">": a > b, ">=": a >= b }[operator];
}

exports.render = (template, data, { partials = {}, filters = {} } = {}) => {
  function evaluate(node, scope, position) {
    const value = (part) => evaluate(part, scope, position);
    switch (node.type) {
      case "literal": return node.value;
      case "path": return node.path.slice(1).reduce(own, lookup(scope, node.path[0]));
      case "not": return !isTrue(value(node.value));
      case "and": return isTrue(value(node.left)) && isTrue(value(node.right));
      case "or": return isTrue(value(node.left)) || isTrue(value(node.right));
      case "compare": return compare(node.operator, value(node.left), value(node.right));
      default: {
        const input = value(node.value);
        const filter = own(filters, node.name) ?? own(FILTERS, node.name);
        if (!filter) throw new TemplateError("Unknown filter: " + node.name, position);
        return filter(input, ...node.args.map(value));
      }
    }
  }

  function show(nodes, scope, active, loop) {
    return nodes.map((node) => {
      const value = (part) => evaluate(part, scope, node.position);
      switch (node.type) {
        case "text": return node.value;
        case "output": return node.raw ? toText(value(node.value)) : escape(toText(value(node.value)));
        case "set": scope.names[node.target] = value(node.value); return "";
        case "if": {
          const branch = node.branches.find(({ test, position }) => test === null || isTrue(evaluate(test, scope, position)));
          return branch ? show(branch.body, scope, active, loop) : "";
        }
        case "for": {
          const list = value(node.list);
          const items = Array.isArray(list) ? list : list && typeof list === "object" ? Object.entries(list).map(([key, item]) => ({ key, value: item })) : [];
          if (items.length === 0) return show(node.empty, child(scope), active, loop);
          return items.map((item, index) => {
            const own = { index: index + 1, first: index === 0, last: index === items.length - 1, parent: loop };
            return show(node.body, child(scope, { loop: own, [node.item]: item }), active, own);
          }).join("");
        }
        default: {
          const text = own(partials, node.name);
          if (typeof text !== "string") throw new TemplateError("Unknown partial: " + node.name, node.position);
          if (active.includes(node.name)) throw new TemplateError("Partial includes itself: " + node.name, node.position);
          const inner = node.data ? { names: Object.create(null), data: value(node.data) } : child(scope);
          return show(parse(text, node.name), inner, [...active, node.name], node.data ? null : loop);
        }
      }
    }).join("");
  }

  return show(parse(template), { names: Object.create(null), data }, [], null);
};

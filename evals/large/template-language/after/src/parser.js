const { TemplateError } = require("./errors.js");
const { isName, parseExpression } = require("./expression.js");
const { tokenize } = require("./lexer.js");

exports.parse = (text, partial) => {
  const root = { body: [] };
  const stack = [];
  let body = root.body;

  for (const { type, value, raw, content, position } of tokenize(text, partial)) {
    if (type === "text") { body.push({ type, value }); continue; }
    const fail = (message) => { throw new TemplateError(message, position); };
    if (type === "output") { body.push({ type, raw, value: parseExpression(content, fail), position }); continue; }

    const [, name, rest] = /^\s*([a-z]+)(?![\w$.])\s*([^]*?)\s*$/.exec(content) ?? fail("Unknown tag");
    const open = stack.at(-1);
    const bare = () => { if (rest) fail("Unexpected text after " + name); };
    if (name === "if") {
      const node = { type: "if", branches: [{ test: parseExpression(rest, fail), body: [], position }], position };
      body.push(node);
      stack.push({ node, outer: body, last: false });
      body = node.branches[0].body;
    } else if (name === "elsif" || name === "else") {
      if (open?.node.type !== "if" || open.last) fail("Unexpected " + name);
      if (name === "else") { bare(); open.last = true; }
      const branch = { test: name === "else" ? null : parseExpression(rest, fail), body: [], position };
      open.node.branches.push(branch);
      body = branch.body;
    } else if (name === "for") {
      const [, item, list] = /^([\w$]+)\s+in(?![\w$.])\s*([^]*)$/.exec(rest) ?? fail("for needs: name in expression");
      if (!isName(item)) fail("Invalid name: " + item);
      const node = { type: "for", item, list: parseExpression(list, fail), body: [], empty: [], position };
      body.push(node);
      stack.push({ node, outer: body, last: false });
      body = node.body;
    } else if (name === "empty") {
      bare();
      if (open?.node.type !== "for" || open.last) fail("Unexpected empty");
      open.last = true;
      body = open.node.empty;
    } else if (name === "end") {
      bare();
      if (!open) fail("Unexpected end");
      body = stack.pop().outer;
    } else if (name === "set") {
      const [, target, expression] = /^([\w$]+)\s*=(?!=)([^]*)$/.exec(rest) ?? fail("set needs: name = expression");
      if (!isName(target)) fail("Invalid name: " + target);
      body.push({ type: "set", target, value: parseExpression(expression, fail), position });
    } else if (name === "include") {
      const [, quoted, more] = /^("[^"]*"|'[^']*')\s*([^]*)$/.exec(rest) ?? fail("include needs a quoted name");
      const [, expression] = more ? /^with(?![\w$.])([^]*)$/.exec(more) ?? fail("Unexpected text after the name") : [];
      body.push({ type: "include", name: quoted.slice(1, -1), data: more ? parseExpression(expression, fail) : null, position });
    } else fail("Unknown tag: " + name);
  }
  if (stack.length > 0) throw new TemplateError(stack.at(-1).node.type + " without end", stack.at(-1).node.position);
  return root.body;
};

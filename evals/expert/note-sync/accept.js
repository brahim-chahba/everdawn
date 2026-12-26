const { merge } = require("./src/merge.js"); const { sync } = require("./src/sync.js");
const freeze = (value) => { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const run = (base, ours, theirs) => merge(freeze(base), freeze(ours), freeze(theirs));
const clean = (base, ours, theirs, expected) => { const got = run(base, ours, theirs); assert.deepEqual(got, { result: expected, conflicts: [] }); return got.result; };
// changes on one side
clean({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2 }, { a: 1 }); clean({ a: 1, b: 2 }, { a: 1, b: 2 }, { b: 2 }, { b: 2 }); clean({ a: 1 }, { a: 1, b: 2 }, { a: 1, c: 3 }, { a: 1, b: 2, c: 3 });
clean({ a: 1 }, {}, {}, {}); clean({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } }, { a: { x: 1, y: 3 } }, { a: { x: 1, y: 3 } }); clean({ a: 0 }, { a: null }, { a: 0 }, { a: null }); clean({ a: null }, { a: null }, {}, {});
clean({ a: { b: { c: 1, d: 1 } } }, { a: { b: { c: 2, d: 1 } } }, { a: { b: { c: 1, d: 3 } } }, { a: { b: { c: 2, d: 3 } } }); clean({}, { a: { x: 1 } }, { a: { y: 2 } }, { a: { x: 1, y: 2 } }); clean({ a: 5 }, { a: { x: 1 } }, { a: { y: 2 } }, { a: { x: 1, y: 2 } });
clean([1, 2], [1, 2], [2, 1], [2, 1]); clean(1, 1, 2, 2);
// conflicts
assert.deepEqual(run({ a: 1 }, { a: 2 }, { a: 3 }), { result: { a: 2 }, conflicts: [{ path: ["a"], base: 1, ours: 2, theirs: 3 }] });
assert.deepEqual(run({ a: 1 }, {}, { a: 3 }), { result: { a: 3 }, conflicts: [{ path: ["a"], base: 1, theirs: 3 }] });
assert.deepEqual(run({ a: 1 }, { a: 2 }, {}), { result: { a: 2 }, conflicts: [{ path: ["a"], base: 1, ours: 2 }] });
assert.deepEqual(run({}, { a: 1 }, { a: { x: 1 } }), { result: { a: 1 }, conflicts: [{ path: ["a"], ours: 1, theirs: { x: 1 } }] });
assert.deepEqual(run({ t: ["a"] }, { t: ["a", "b"] }, { t: ["a", "c"] }), { result: { t: ["a", "b"] }, conflicts: [{ path: ["t"], base: ["a"], ours: ["a", "b"], theirs: ["a", "c"] }] });
assert.deepEqual(run({ b: 1, B: 1, a: { z: 1 } }, { b: 2, B: 2, a: { z: 2 } }, { b: 3, B: 3, a: { z: 3 } }).conflicts.map((item) => item.path), [["B"], ["a", "z"], ["b"]]);
// records
const n = (id, text = id) => ({ id, text }); const ids = (value) => value.map((item) => item.id).join("");
clean([n("a"), n("b")], [n("b")], [n("a"), n("b", "new")], [n("b", "new")]); clean([n("a")], [n("a"), n("b")], [n("a"), n("c")], [n("a"), n("c"), n("b")]);
clean([n("a")], [n("a", "x"), n("b")], [n("a")], [n("a", "x"), n("b")]); clean([], [n("a")], [n("b"), n("c")], [n("b"), n("c"), n("a")]); clean({}, { l: [n("a")] }, { l: [n("b")] }, { l: [n("b"), n("a")] });
const order = (base, ours, theirs) => { const list = (text) => [...text].map((id) => n(id)); const got = run(list(base), list(ours), list(theirs)); assert.deepEqual(got.conflicts, []); return ids(got.result); };
assert.equal(order("abc", "abcx", "cab"), "cxab"); assert.equal(order("abc", "cba", "bca"), "cba"); assert.equal(order("abc", "axbc", "abyc"), "axbyc"); assert.equal(order("abcd", "bcd", "dabc"), "dbc"); assert.equal(order("abc", "ac", "xyabcz"), "xyacz"); assert.equal(order("abc", "acb", "abcx"), "acxb"); assert.equal(order("abcd", "abcdz", "acbd"), "acbdz"); assert.equal(order("ab", "xab", "yba"), "xyba");
let got = run([n("a"), n("b"), n("c")], [n("a"), n("c")], [n("a"), n("b", "new"), n("c")]);
assert.deepEqual(got, { result: [n("a"), n("b", "new"), n("c")], conflicts: [{ path: ["b"], base: n("b"), theirs: n("b", "new") }] });
got = run({ l: [n("a")] }, { l: [n("a", "x")] }, { l: [n("a", "y")] }); assert.deepEqual(got, { result: { l: [n("a", "x")] }, conflicts: [{ path: ["l", "a", "text"], base: "a", ours: "x", theirs: "y" }] });
for (const other of [[n("a"), n("a")], [{ id: 1 }], ["a"], [null]]) assert.equal(run({ l: [] }, { l: other }, { l: [n("b")] }).conflicts.length, 1);
clean({ l: [n("a"), n("a")] }, { l: [n("b")] }, { l: [n("c")] }, { l: [n("c"), n("b")] });
// results
assert.deepEqual(Object.keys(run({ z: 1, k: 1 }, { k: 2, z: 1, m: 1 }, { q: 1, z: 2, k: 1, p: 1 }).result), ["k", "z", "m", "q", "p"]);
const proto = run(JSON.parse('{"__proto__":{"a":1},"constructor":1}'), JSON.parse('{"__proto__":{"a":1,"b":2},"constructor":1}'), JSON.parse('{"__proto__":{"a":3}}')); assert.equal(JSON.stringify(proto), '{"result":{"__proto__":{"a":3,"b":2}},"conflicts":[]}');
clean({}, { a: 1 }, { constructor: 2 }, { a: 1, constructor: 2 });
const objects = (value, all = new Set()) => { if (value && typeof value === "object") { all.add(value); Object.values(value).forEach((item) => objects(item, all)); } return all; };
const input = [{ a: { x: [1] }, l: [n("a")], t: [{}] }, { a: { x: [1], y: {} }, l: [n("a"), n("b")], t: [{ q: {} }] }, { a: { x: [1], z: {} }, l: [n("a"), n("c")], t: [{ r: {} }] }]; got = run(...input);
const inside = new Set(input.flatMap((value) => [...objects(value)])); for (const item of objects(got)) assert.ok(!inside.has(item)); for (const item of objects(got.result)) assert.ok(!objects(got.conflicts).has(item)); assert.ok(!Object.isFrozen(run({}, { a: {} }, {}).result.a));
assert.deepEqual(sync({ notes: [n("a"), n("b")] }, { document: { notes: [n("a")] }, revision: 4 }, { document: { notes: [n("a"), n("b")] }, revision: 2 }), { document: { notes: [n("a")] }, revision: 5, conflicts: 0 });
assert.equal(sync({ a: 1 }, { document: { a: 2 }, revision: 1 }, { document: { a: 3 }, revision: 1 }).conflicts, 1);

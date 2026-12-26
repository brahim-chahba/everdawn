const { createBooking } = require("./src/booking.js");
const tick = (turns = 60) => new Promise((resolve) => { const next = () => (turns-- > 0 ? setImmediate(next) : resolve()); next(); });
const code = (expected) => (error) => { assert.equal(error.code, expected, error.stack); return true; };
const settled = async (promise) => { let state = "waiting"; promise.then(() => { state = "done"; }, () => { state = "failed"; }); await tick(); return state; };
const MIN = 60_000;
function world(shows, options = {}) {
  const data = new Map(Object.entries(shows).map(([id, seats]) => [`show:${id}`, { seats, title: `T${id}` }]));
  const w = { data, time: 0, payments: [], blocked: null, broken: null, pay: async () => {} };
  const pass = async (keys, kind) => { for (let i = 0; i < 3; i += 1) await new Promise(setImmediate); while (w.blocked?.(keys)) await new Promise(setImmediate); if (w.broken?.(kind, keys)) throw new Error("store down"); };
  const store = {
    get: async (key) => { await pass([key], "get"); return structuredClone(data.get(key)); },
    write: async (changes) => { const copy = structuredClone(changes); await pass(Object.keys(copy), "write"); for (const [key, value] of Object.entries(copy)) data.set(key, value); },
  };
  w.booking = createBooking({ store, now: () => w.time, pay: (reservation) => { w.payments.push(reservation.id); return w.pay(reservation); }, ...options });
  w.reserve = (key, items, customer = "ann") => w.booking.reserve({ key, customer, items: Object.entries(items).map(([show, seats]) => ({ show, seats })) });
  return w;
}
// requests
let w = world({ a: 5, b: 5 });
assert.deepEqual(await w.booking.reserve({ key: "k", customer: "ann", items: [{ show: "b", seats: 1 }, { show: "a", seats: 1 }, { show: "b", seats: 2 }] }), { id: "k", customer: "ann", items: [{ show: "a", seats: 1 }, { show: "b", seats: 3 }], status: "held", expires: 10 * MIN });
assert.deepEqual([await w.booking.available("a"), await w.booking.available("b")], [4, 2]); await assert.rejects(w.booking.available("z"), code("NO_SHOW"));
for (const items of [[], [{ show: "a", seats: 0 }], [{ show: "a", seats: -1 }], [{ show: "a", seats: 1.5 }], [{ show: "a", seats: "1" }], [{ show: "a", seats: 1 }, { show: "a", seats: NaN }]]) await assert.rejects(w.booking.reserve({ key: "bad", customer: "ann", items }), code("BAD_REQUEST"));
await assert.rejects(w.reserve("x", { a: 1, z: 1 }), code("NO_SHOW")); await assert.rejects(w.reserve("x", { b: 9, z: 1 }), code("NO_SHOW")); await assert.rejects(w.reserve("x", { a: 1, b: 3 }), code("SOLD_OUT"));
await assert.rejects(w.booking.reserve({ key: "x", customer: "ann", items: [{ show: "a", seats: 3 }, { show: "a", seats: 2 }] }), code("SOLD_OUT")); assert.equal(await w.booking.available("a"), 4); assert.equal(w.data.get("show:a").seats, 5); assert.equal(w.data.get("show:a").title, "Ta");
assert.equal((await w.reserve("x", { a: 4 })).status, "held"); assert.equal(await w.booking.available("a"), 0);
// the same key again
w = world({ a: 5, b: 5 }); const [one, two] = await Promise.all([w.reserve("k", { a: 2, b: 1 }), w.reserve("k", { b: 1, a: 2 })]); assert.deepEqual(one, two); assert.equal(await w.booking.available("a"), 3);
await assert.rejects(w.reserve("k", { a: 2 }), code("KEY_REUSED")); await assert.rejects(w.reserve("k", { a: 2, b: 2 }), code("KEY_REUSED")); await assert.rejects(w.reserve("k", { a: 2, b: 1 }, "bob"), code("KEY_REUSED"));
w.time = 11 * MIN; assert.deepEqual(await w.reserve("k", { a: 2, b: 1 }), one); assert.equal(await w.booking.available("a"), 5);
w = world({ a: 5 }); await w.reserve("k", { a: 1 }); await w.booking.confirm("k"); assert.equal((await w.reserve("k", { a: 1 })).status, "confirmed");
w = world({ a: 1 }); await w.reserve("first", { a: 1 }); await assert.rejects(w.reserve("k", { a: 1 }), code("SOLD_OUT")); w.time = 10 * MIN; assert.equal((await w.reserve("k", { a: 1 })).expires, 20 * MIN);
// races
w = world({ a: 10, b: 4 }); let results = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => w.reserve(`k${i}`, i % 2 ? { a: 1, b: 1 } : { b: 1, a: 1 })));
assert.equal(results.filter((item) => item.status === "fulfilled").length, 4); assert.ok(results.every((item) => item.status === "fulfilled" || item.reason.code === "SOLD_OUT")); assert.deepEqual([await w.booking.available("a"), await w.booking.available("b")], [6, 0]);
w = world({ a: 3 }); await w.reserve("p", { a: 1 }); await Promise.all([w.booking.confirm("p"), w.reserve("q", { a: 1 }), w.reserve("r", { a: 1 })]); w.time = 60 * MIN; assert.equal(await w.booking.available("a"), 2);
// waiting
w = world({ a: 5, b: 5, c: 5 }); w.blocked = (keys) => keys.includes("show:a"); const slow = w.reserve("s", { a: 1 }); await tick(); assert.equal(await settled(w.reserve("t", { b: 1 })), "done"); assert.equal(await settled(w.booking.available("c")), "done"); assert.equal(await settled(slow), "waiting"); w.blocked = null; await slow;
// payment
w = world({ a: 2 }); await w.reserve("k", { a: 2 }); let finish; w.pay = () => new Promise((resolve, reject) => { finish = { resolve, reject }; });
let calls = [w.booking.confirm("k"), w.booking.confirm("k")]; await tick(); calls.push(w.booking.confirm("k")); await tick(); assert.deepEqual(w.payments, ["k"]);
assert.equal(await settled(w.booking.available("a")), "done"); assert.equal(await settled(w.reserve("other", { a: 1 })), "failed"); w.time = 30 * MIN; assert.equal(await w.booking.available("a"), 0); await assert.rejects(w.reserve("late", { a: 1 }), code("SOLD_OUT"));
finish.resolve(); for (const got of await Promise.all(calls)) assert.deepEqual(got, { id: "k", customer: "ann", items: [{ show: "a", seats: 2 }], status: "confirmed" });
assert.equal((await w.booking.confirm("k")).status, "confirmed"); assert.deepEqual(w.payments, ["k"]); assert.equal(await w.booking.available("a"), 0);
w = world({ a: 2 }); await assert.rejects(w.booking.confirm("none"), code("NO_RESERVATION")); await w.reserve("k", { a: 2 }); w.time = 10 * MIN; await assert.rejects(w.booking.confirm("k"), code("EXPIRED")); assert.deepEqual(w.payments, []);
w = world({ a: 2 }); await w.reserve("k", { a: 2 }); w.time = 5 * MIN; w.pay = async () => { throw new Error("card"); }; results = await Promise.allSettled([w.booking.confirm("k"), w.booking.confirm("k")]); assert.ok(results.every((item) => item.reason?.code === "PAYMENT_FAILED")); assert.equal(w.payments.length, 1); assert.equal(await w.booking.available("a"), 0);
w.pay = async () => {}; assert.equal((await w.booking.confirm("k")).status, "confirmed"); w = world({ a: 2 }); await w.reserve("k", { a: 2 }); w.pay = async () => { w.time = 12 * MIN; throw new Error("card"); }; await assert.rejects(w.booking.confirm("k"), code("PAYMENT_FAILED")); assert.equal(await w.booking.available("a"), 2); await assert.rejects(w.booking.confirm("k"), code("EXPIRED"));
// a store that fails
w = world({ a: 2, b: 2 }); w.broken = (kind) => kind === "write"; await assert.rejects(w.reserve("k", { a: 1, b: 1 }), /store down/); w.broken = (kind, keys) => kind === "get" && keys.includes("show:b"); await assert.rejects(w.reserve("k", { a: 1, b: 1 }), /store down/); w.broken = null;
assert.deepEqual([await w.booking.available("a"), await w.booking.available("b")], [2, 2]); await w.reserve("k", { a: 1, b: 1 }); w.pay = async () => { w.broken = (kind) => kind === "write"; }; await assert.rejects(w.booking.confirm("k"), /store down/); assert.deepEqual(w.payments, ["k"]);
w.time = 50 * MIN; assert.equal(await w.booking.available("a"), 1); w.broken = null; await assert.rejects(w.reserve("m", { a: 2 }), code("SOLD_OUT")); assert.equal((await w.booking.confirm("k")).status, "confirmed"); assert.deepEqual(w.payments, ["k"]); assert.equal(await w.booking.available("a"), 1);
// a new process finds everything in the store
w = world({ a: 3 }); await w.reserve("k", { a: 1 }); await w.reserve("l", { a: 1 }); await w.booking.confirm("k"); const again = createBooking({ store: { get: async (key) => structuredClone(w.data.get(key)), write: async (changes) => { for (const [key, value] of Object.entries(changes)) w.data.set(key, structuredClone(value)); } }, now: () => 1, pay: async () => { throw new Error("no"); } });
assert.equal(await again.available("a"), 1); assert.equal((await again.confirm("k")).status, "confirmed"); assert.equal((await again.reserve({ key: "l", customer: "ann", items: [{ show: "a", seats: 1 }] })).status, "held");

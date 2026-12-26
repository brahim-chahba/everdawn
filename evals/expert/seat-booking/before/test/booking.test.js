const test = require("node:test");
const assert = require("node:assert/strict");
const { createBooking } = require("../src/booking.js");

function memoryStore(values) {
  const data = new Map(Object.entries(values));
  return { get: async (key) => structuredClone(data.get(key)), write: async (changes) => { for (const [key, value] of Object.entries(changes)) data.set(key, structuredClone(value)); } };
}

test("a reservation is held and confirmed", async () => {
  const booking = createBooking({ store: memoryStore({ "show:a": { seats: 3 } }), pay: async () => {}, now: () => 0 });
  assert.equal((await booking.reserve({ key: "k", customer: "ann", items: [{ show: "a", seats: 2 }] })).status, "held");
  assert.equal(await booking.available("a"), 1);
  assert.equal((await booking.confirm("k")).status, "confirmed");
  assert.equal(await booking.available("a"), 1);
});

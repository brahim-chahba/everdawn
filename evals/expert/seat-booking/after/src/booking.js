const { fail } = require("./errors.js");
const { createLocks } = require("./locks.js");
const { taken } = require("./seats.js");

const HOLD_MS = 10 * 60 * 1000;

exports.createBooking = ({ store, pay, now }) => {
  const locked = createLocks();
  const confirming = new Map(); // id -> the running call
  const paying = new Set(); // the hold of these ids does not end
  const paid = new Set(); // paid, but not stored yet

  const kept = { has: (id) => paying.has(id) || paid.has(id) };
  const showKeys = (items) => items.map((item) => `show:${item.show}`);
  const sameItems = (a, b) => a.length === b.length && a.every((item, index) => item.show === b[index].show && item.seats === b[index].seats);

  async function available(id) {
    const show = await store.get(`show:${id}`);
    if (!show) throw fail("NO_SHOW");
    return show.seats - taken(show, now(), kept);
  }

  async function reserve({ key, customer, items: wanted }) {
    if (!Array.isArray(wanted) || wanted.length === 0 || wanted.some((item) => !Number.isSafeInteger(item.seats) || item.seats <= 0)) throw fail("BAD_REQUEST");
    const perShow = new Map();
    for (const { show, seats } of wanted) perShow.set(show, (perShow.get(show) ?? 0) + seats);
    const items = [...perShow].map(([show, seats]) => ({ show, seats })).sort((a, b) => (a.show < b.show ? -1 : 1));
    return locked([`reservation:${key}`], async () => {
      const existing = await store.get(`reservation:${key}`);
      if (existing) {
        if (existing.customer !== customer || !sameItems(existing.items, items)) throw fail("KEY_REUSED");
        return existing;
      }
      return locked(showKeys(items), async () => {
        const shows = await Promise.all(showKeys(items).map((name) => store.get(name)));
        if (shows.some((show) => !show)) throw fail("NO_SHOW");
        const time = now();
        if (shows.some((show, index) => show.seats - taken(show, time, kept) < items[index].seats)) throw fail("SOLD_OUT");
        const reservation = { id: key, customer, items, status: "held", expires: time + HOLD_MS };
        const changes = { [`reservation:${key}`]: reservation };
        shows.forEach((show, index) => { changes[`show:${items[index].show}`] = { ...show, holds: [...(show.holds ?? []), { id: key, seats: items[index].seats, expires: reservation.expires }] }; });
        await store.write(changes);
        return reservation;
      });
    });
  }

  async function finish(id) {
    const reservation = await store.get(`reservation:${id}`);
    if (!reservation) throw fail("NO_RESERVATION");
    if (reservation.status === "confirmed") return reservation;
    if (!paid.has(id)) {
      // Under the locks of the shows, so nobody can take the seats between the check and the payment.
      await locked(showKeys(reservation.items), async () => {
        if (reservation.expires <= now()) throw fail("EXPIRED");
        paying.add(id);
      });
      try {
        await pay(structuredClone(reservation));
        paid.add(id);
      } catch {
        throw fail("PAYMENT_FAILED");
      } finally {
        paying.delete(id);
      }
    }
    return locked(showKeys(reservation.items), async () => {
      const { expires: _expires, ...confirmed } = { ...reservation, status: "confirmed" };
      const changes = { [`reservation:${id}`]: confirmed };
      for (const name of showKeys(reservation.items)) {
        const show = await store.get(name);
        changes[name] = { ...show, holds: show.holds.map((hold) => (hold.id === id ? { id, seats: hold.seats, confirmed: true } : hold)) };
      }
      await store.write(changes);
      paid.delete(id);
      return confirmed;
    });
  }

  function confirm(id) {
    if (!confirming.has(id)) confirming.set(id, finish(id).finally(() => confirming.delete(id)));
    return confirming.get(id);
  }

  return { reserve, confirm, available };
};

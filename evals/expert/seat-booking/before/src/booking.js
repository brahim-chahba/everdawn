const { fail } = require("./errors.js");
const { taken } = require("./seats.js");

const HOLD_MS = 10 * 60 * 1000;

exports.createBooking = ({ store, pay, now }) => {
  async function available(id) {
    const show = await store.get(`show:${id}`);
    if (!show) throw fail("NO_SHOW");
    return show.seats - taken(show, now());
  }

  async function reserve({ key, customer, items }) {
    if (items.length === 0) throw fail("BAD_REQUEST");
    const expires = now() + HOLD_MS;
    for (const item of items) {
      if (await available(item.show) < item.seats) throw fail("SOLD_OUT");
      const show = await store.get(`show:${item.show}`);
      show.holds = [...(show.holds ?? []), { id: key, seats: item.seats, expires }];
      await store.write({ [`show:${item.show}`]: show });
    }
    const reservation = { id: key, customer, items, status: "held", expires };
    await store.write({ [`reservation:${key}`]: reservation });
    return reservation;
  }

  async function confirm(id) {
    const reservation = await store.get(`reservation:${id}`);
    if (!reservation) throw fail("NO_RESERVATION");
    if (reservation.expires < now()) throw fail("EXPIRED");
    try { await pay(reservation); } catch { throw fail("PAYMENT_FAILED"); }
    for (const item of reservation.items) {
      const show = await store.get(`show:${item.show}`);
      for (const hold of show.holds) if (hold.id === id) hold.confirmed = true;
      await store.write({ [`show:${item.show}`]: show });
    }
    reservation.status = "confirmed";
    await store.write({ [`reservation:${id}`]: reservation });
    return reservation;
  }

  return { reserve, confirm, available };
};

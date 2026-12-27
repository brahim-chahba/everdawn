# Booking

`createBooking({ store, pay, now })` in src/booking.js returns `{ reserve, confirm, available }`. All three are asynchronous, and many calls run at the same time in one process.

- `store.get(key)` resolves to a copy of the stored value, or `undefined`. `store.write({ key: value, … })` stores all the given values or, if it rejects, none. Both can take any time and can reject.
- `pay(reservation)` resolves when the customer has paid and rejects when not. It can take minutes.
- `now()` is the time in milliseconds.

A show is stored under `show:<id>` as `{ seats }`, the number of its seats. Booking may add fields to that value, but must keep `seats`. Everything Booking has to remember between calls is in the store, except for what concerns calls that are still running and payments whose result could not be stored.

An error of the rules below is an `Error` with the given `code`.

## reserve({ key, customer, items })

Holds seats for ten minutes. `items` is a list of `{ show, seats }`. Items for the same show add up.

- `BAD_REQUEST` if `items` is empty or a `seats` is not a whole number above 0.
- `NO_SHOW` if a show does not exist, else `SOLD_OUT` if a show has too few available seats. Then nothing is held for any show.
- Resolves to `{ id, customer, items, status: "held", expires }`. `id` is the `key`, `items` has one entry per show sorted by show id, and `expires` is the time at which the hold ends.
- The same request may arrive again, also while the first is still running. If a reservation with this key exists, it is returned as it is now stored, even if it has expired, and nothing else happens. If its customer or its seats per show differ, the call fails with `KEY_REUSED`. A request that failed is not remembered.

## confirm(id)

Takes the payment and makes the reservation final.

- `NO_RESERVATION` if there is none, `EXPIRED` if its hold has ended. Neither takes a payment.
- Resolves to the reservation with `status: "confirmed"` and without `expires`. Confirming it again returns the same, without a payment. Calls for the same id that run at the same time share one payment and one outcome.
- If `pay` rejects, the call fails with `PAYMENT_FAILED`. The hold stays as it was, and the customer can try again until it ends.
- A hold does not end while its payment is running.
- If the customer has paid and the result cannot be stored, the call fails with the error of the store. The seats stay taken from then on, and the next `confirm` stores the result without another payment.

## available(show)

The seats that are neither confirmed nor held. `NO_SHOW` if the show does not exist. A hold ends exactly at `expires`: at that moment its seats are available.

## At the same time

- Seats are never sold twice, whatever calls run at the same time.
- Calls for different shows never wait for each other, and nobody but the callers of the same `confirm` waits for a payment.
- An error in one call never blocks a later call.

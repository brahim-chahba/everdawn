# Invoices and refunds

All amounts are whole cents and include tax. They can be as large as 10^13, and every result must be exact to the cent. The inputs are never changed.

"Rounded" always means to the nearest cent, a half upwards.

"Shared out" means: an amount is divided over parts in proportion to their weights, so that the shares add up to it exactly. Each part first gets its exact share rounded down. The cents that are left go one each to the parts whose exact share lost the most by that, among equals to the earlier part.

## invoice(order, shop)

`order` is `{ lines: [{ id, sku, quantity }], codes: ["SPRING"] }`. `shop` is

```
{ goods: { tea: { price: 450, tax: 7, group: "food", tiers: [{ from: 10, price: 400 }] } },
  vouchers: { SPRING: { percent: 10, group: "food", max: 500, min: 2000, alone: true },
              FIVE: { amount: 500 } },
  shipping: { price: 490, freeFrom: 5000 } }
```

`tax` is a whole percentage. `tiers`, `group`, `max`, `min`, `alone` and `freeFrom` can be missing, and so can `codes`. A voucher has either `percent` (1 to 100) or `amount`.

1. **Price of a line.** The quantity times the price of the goods. With `tiers`, the tier with the highest `from` that is not above the quantity decides. The quantity that counts for this is that of all the lines with the same sku together.
2. **Which vouchers count.** The codes are looked at in the given order. A code is refused with the first reason that fits:
   - `UNKNOWN`: there is no such voucher.
   - `TWICE`: the same code stood before.
   - `ALONE`: the voucher is `alone` and the order has another code that is not refused as `UNKNOWN` or `TWICE`. The other vouchers are not affected.
   - `NOTHING`: none of the lines is in its `group`. A voucher without `group` is for all lines.
   - `MINIMUM`: its lines cost less than `min` together, before any voucher.
3. **Discounts.** First the vouchers with `percent`, then those with `amount`, each in the order of the codes. A percentage is taken of what its lines cost at that moment, all together, rounded, and is at most `max`. An amount is at most what its lines still cost. The discount is shared out over its lines, weighted with what each costs at that moment.
4. **Shipping.** `shipping.price`, or 0 if the lines cost `freeFrom` or more after all discounts.
5. **Tax.** The shipping is shared out over the tax rates of the lines, the lowest rate first, weighted with what the lines of each rate cost after discounts. If all weights are 0, the highest rate gets all of it. The tax of a rate is then calculated once, from the sum of its lines and its shipping: `sum × rate / (100 + rate)`, rounded.

It returns

```
{ lines: [{ id, sku, quantity, tax, price, discount, total }],   // rate, price of the line, its discounts, what is left
  vouchers: [{ code, discount }],                          // those that count, in the order they were applied
  refused: [{ code, reason }],                             // in the order of the codes
  shipping: 490,
  taxes: [{ rate, sum, tax }],                             // lowest rate first, each rate of a line once
  total }                                                  // lines and shipping
```

## refund(invoice, earlier, returned)

`returned` is `[{ id, quantity }]`, `earlier` is the list of all former results of `refund` for this invoice, oldest first. Lines have different ids. If an id occurs twice in `returned`, the quantities add up. A quantity of 0 is allowed.

- An `Error` with the `code` `BAD_RETURN` if a line does not exist, a quantity is not a whole number of 0 or more, or more would be returned than was bought, with the earlier returns.
- After `k` pieces of a line with `quantity` pieces have come back in all refunds, the customer has got back `total × k / quantity`, rounded. A refund pays the difference to what was paid before for this line.
- The shipping is paid back with the refund after which nothing of the order is left with the customer, and only once.
- The tax of a rate is calculated again from the sum that is left of it, in the same way as in the invoice. The refund contains the difference to the tax before. The shipping belongs to the rates as it did in the invoice.

It returns `{ lines: [{ id, quantity, amount }], shipping, taxes: [{ rate, sum, tax }], total }`. `lines` has one entry for each line of `returned`, in the order of the invoice. `taxes` has all the rates of the invoice, also those with 0; `sum` is what is paid back of the rate now, and `tax` the tax in it.

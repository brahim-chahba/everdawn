# Pricing

total(items, coupon) returns the price of an order in whole cents.

- Each item has a price in cents and a quantity.
- From 10 pieces of one item, that item costs 10% less. Its price is rounded to whole cents after the quantity is applied.
- A coupon takes off its percentage after the quantity discount. The result is rounded to whole cents.
- A coupon never applies to gift cards (`gift: true`), and neither does the quantity discount.
- A coupon is valid up to and including the day in `until`. Without `until` it does not expire.

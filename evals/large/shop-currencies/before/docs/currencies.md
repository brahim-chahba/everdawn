# Currencies

- A currency is a three-letter code. EUR is the default everywhere: for a product or a fixed coupon without a currency, and for orders stored before currencies existed.
- Amounts stay whole numbers in the smallest unit of their currency. JPY has no decimals, KWD has three, all others have two.
- formatMoney(amount, currency) gives "12.34 EUR", "1234 JPY", "1.234 KWD" or "-0.05 USD". It is available to shop code.
- A cart holds one currency, that of its products. Adding a product of another currency throws CURRENCY_MISMATCH. An empty cart, also one that was emptied, takes any currency.
- A percent coupon works in every currency. A fixed coupon works only in its own; otherwise placing the order throws CURRENCY_MISMATCH.
- Shipping is free from a certain amount on, per currency:

| Currency | Shipping | Free from |
|---|---|---|
| EUR | 4.90 | 50.00 |
| USD | 5.90 | 60.00 |
| JPY | 800 | 8000 |
| KWD | 1.500 | 15.000 |

- An order in a currency that is not in this table throws NO_SHIPPING.
- An order has a field currency.
- Amounts of different currencies are never added up. salesReport returns { orders, totals, text }. orders is the number of orders. totals maps each currency that occurs, in alphabetical order, to { orders, total, refunded }. text has one line per currency in the same order, such as "EUR: 2 orders, 34.80 EUR, refunded 0.00 EUR"; with one order it says "1 order".
- toCsv gets a last column currency. Its amounts are written with the decimals of their currency, without the code.
- receipt shows every amount with formatMoney.

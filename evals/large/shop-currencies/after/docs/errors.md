# Error codes

| Code | Thrown when |
|---|---|
| EMPTY_CART | an order is placed with an empty cart |
| UNKNOWN_PRODUCT | a sku is not in the catalog |
| BAD_QUANTITY | a quantity is not a whole number of at least 1 |
| BAD_COUPON | a coupon has an unknown type or an invalid value |
| OVER_REFUND | a refund is not a positive whole number or exceeds what is left |
| CURRENCY_MISMATCH | a cart or a fixed coupon would mix currencies |
| NO_SHIPPING | there is no shipping price for the currency of the order |

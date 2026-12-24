# Orders

All amounts are whole numbers in the smallest unit of money (cents for euros).

- createCatalog(products) offers find(sku). A product is { sku, name, price, vat }; vat is a percentage and already part of the price.
- createCart(catalog) offers add(sku, quantity = 1), remove(sku) and lines(). Adding a product twice raises the quantity of its line. remove drops the whole line.
- placeOrder(cart, { id, coupon }) returns { id, lines, subtotal, discount, shipping, tax, total }.
- A percent coupon { type: "percent", value } takes value % off the subtotal. A fixed coupon { type: "fixed", value } takes value off, but never more than the subtotal.
- Shipping depends on the subtotal after the discount.
- tax is the VAT contained in the goods, not in the shipping. The discount is spread over the VAT rates in proportion to their share of the subtotal. The VAT of each rate is rounded on its own, half up.
- total is subtotal - discount + shipping.
- refund(order, amount) returns a new order with the refund added to its list refunds. The refunds of an order can never exceed its total.
- salesReport(orders), toCsv(orders) and receipt(order) present orders. Orders are stored as JSON and read back later, also by newer versions of the shop.

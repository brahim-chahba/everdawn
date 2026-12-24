const COST = 490;
const FREE_FROM = 5000;

exports.shippingFor = (amount) => (amount >= FREE_FROM ? 0 : COST);

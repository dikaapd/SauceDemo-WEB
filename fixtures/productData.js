const PRODUCTS = Object.freeze({
  BACKPACK: Object.freeze({
    name: "Sauce Labs Backpack",
    price: 29.99,
  }),
  BIKE_LIGHT: Object.freeze({
    name: "Sauce Labs Bike Light",
    price: 9.99,
  }),
  BOLT_T_SHIRT: Object.freeze({
    name: "Sauce Labs Bolt T-Shirt",
    price: 15.99,
  }),
  FLEECE_JACKET: Object.freeze({
    name: "Sauce Labs Fleece Jacket",
    price: 49.99,
  }),
  ONESIE: Object.freeze({
    name: "Sauce Labs Onesie",
    price: 7.99,
  }),
  RED_T_SHIRT: Object.freeze({
    name: "Test.allTheThings() T-Shirt (Red)",
    price: 15.99,
  }),
});

const SORT_OPTIONS = Object.freeze({
  NAME_ASC: "az",
  NAME_DESC: "za",
  PRICE_ASC: "lohi",
  PRICE_DESC: "hilo",
});

module.exports = {
  PRODUCTS,
  SORT_OPTIONS,
  EXPECTED_PRODUCT_COUNT: Object.keys(PRODUCTS).length,
};

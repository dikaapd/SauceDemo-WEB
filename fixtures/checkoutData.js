const config = require("../config/config");

const CHECKOUT_CUSTOMER = Object.freeze({
  firstName: config.checkoutInfo.firstName,
  lastName: config.checkoutInfo.lastName,
  postalCode: config.checkoutInfo.postalCode,
});

const CHECKOUT_EDGE_CASES = Object.freeze({
  SPECIAL_CHARACTERS: Object.freeze({
    firstName: "QA-O'Neil",
    lastName: "Tester #1",
    postalCode: "17123",
  }),
  WHITESPACE_ONLY_FIRST_NAME: "   ",
});

const CHECKOUT_MESSAGES = Object.freeze({
  SUCCESS: "Thank you for your order!",
  FIRST_NAME_REQUIRED: "Error: First Name is required",
  LAST_NAME_REQUIRED: "Error: Last Name is required",
  POSTAL_CODE_REQUIRED: "Error: Postal Code is required",
});

module.exports = {
  CHECKOUT_CUSTOMER,
  CHECKOUT_EDGE_CASES,
  CHECKOUT_MESSAGES,
};

const config = require("../config/config");

const standardUser = {
  username: config.credentials.username,
  password: config.credentials.password,
};

module.exports = {
  standardUser,
  validUser: standardUser,
  lockedOutUser: {
    username: config.credentials.lockedUsername,
    password: config.credentials.password,
  },
  invalidUser: {
    username: config.credentials.invalidUsername,
    password: config.credentials.invalidPassword,
  },
  incorrectPasswordUser: {
    username: config.credentials.username,
    password: config.credentials.invalidPassword,
  },
};

const path = require("node:path");

require("dotenv").config({
  path: path.resolve(__dirname, "../.env"),
});

const projectRoot = path.resolve(__dirname, "..");

const config = {
  baseUrl: process.env.SAUCE_BASE_URL || "https://www.saucedemo.com/",

  credentials: {
    username: process.env.SAUCE_USERNAME,
    password: process.env.SAUCE_PASSWORD,
    lockedUsername: process.env.SAUCE_LOCKED_USERNAME || "locked_out_user",
    invalidUsername: process.env.SAUCE_INVALID_USERNAME || "invalid_user",
    invalidPassword: process.env.SAUCE_INVALID_PASSWORD || "wrong_password",
  },

  headed: process.env.HEADED?.toLowerCase() === "true",

  viewport: {
    width: 1280,
    height: 720,
  },

  timeouts: {
    implicit: 0,
    pageLoad: 30000,
    script: 30000,
    explicit: 10000,
    download: 20000,
  },

  visual: {
    update: process.env.UPDATE_SNAPSHOTS?.toLowerCase() === "true",
    threshold: 0.1,
    maxDiffRatio: 0.01,
  },

  checkoutInfo: {
    firstName: process.env.CHECKOUT_FIRST_NAME || "QA",
    lastName: process.env.CHECKOUT_LAST_NAME || "Tester",
    postalCode: process.env.CHECKOUT_POSTAL_CODE || "17123",
  },

  paths: {
    projectRoot,
    orderDownloads: path.join(projectRoot, "reports", "orders"),
    screenshots: path.join(projectRoot, "screenshots"),
  },
};

config.validateCredentials = function validateCredentials() {
  const { username, password } = config.credentials;

  if (!username || !password) {
    throw new Error("SAUCE_USERNAME dan SAUCE_PASSWORD wajib diisi pada file .env.");
  }
};

config.validateCheckoutInfo = function validateCheckoutInfo() {
  const { firstName, lastName, postalCode } = config.checkoutInfo;

  if (![firstName, lastName, postalCode].every((value) => value?.trim())) {
    throw new Error("Checkout information tidak boleh kosong.");
  }
};

module.exports = config;

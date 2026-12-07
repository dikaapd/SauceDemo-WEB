const { before, beforeEach, afterEach } = require("mocha");

const config = require("../config/config");
const createDriver = require("../config/driver");
const LoginPage = require("../pages/LoginPage");
const CartPage = require("../pages/CartPage");
const CheckoutPage = require("../pages/CheckoutPage");

const { loginAsStandardUser } = require("./testSession");
const { captureScreenshotAndQuit } = require("./testLifecycle");

function useTestSession({ authenticated = true } = {}) {
  const session = {};

  before(function () {
    config.validateCredentials();
  });

  beforeEach(async function () {
    session.driver = await createDriver();

    session.loginPage = new LoginPage(session.driver);
    session.cartPage = new CartPage(session.driver);
    session.checkoutPage = new CheckoutPage(session.driver);

    if (authenticated) {
      const result = await loginAsStandardUser(session.driver);

      session.loginPage = result.loginPage;
      session.inventoryPage = result.inventoryPage;
    } else {
      await session.loginPage.open();
    }
  });

  afterEach(async function () {
    const driver = session.driver;
    session.driver = null;

    try {
      await captureScreenshotAndQuit(driver, this.currentTest);
    } finally {
      session.loginPage = null;
      session.inventoryPage = null;
      session.cartPage = null;
      session.checkoutPage = null;
    }
  });

  return session;
}

module.exports = { useTestSession };

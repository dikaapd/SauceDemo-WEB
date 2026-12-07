const { until } = require("selenium-webdriver");

const config = require("../config/config");
const LoginPage = require("../pages/LoginPage");
const InventoryPage = require("../pages/InventoryPage");

async function loginAsStandardUser(driver) {
  config.validateCredentials();

  const loginPage = new LoginPage(driver);
  const inventoryPage = new InventoryPage(driver);

  await loginPage.open();
  await loginPage.login(config.credentials.username, config.credentials.password);

  await driver.wait(until.urlContains("/inventory.html"), config.timeouts.explicit);
  await inventoryPage.waitUntilLoaded();

  return { loginPage, inventoryPage };
}

module.exports = { loginAsStandardUser };

const { describe, it } = require("mocha");
const assert = require("node:assert/strict");

const config = require("../../config/config");
const MenuPage = require("../../pages/MenuPage");
const { useTestSession } = require("../../utils/testHooks");

async function waitForLoginPage(driver, loginPage) {
  const expectedPath = new URL(config.baseUrl).pathname || "/";

  await driver.wait(
    async () => {
      const currentPath = new URL(await driver.getCurrentUrl()).pathname;

      return (
        currentPath === expectedPath &&
        (await loginPage.isDisplayed(loginPage.loginButton))
      );
    },
    config.timeouts.explicit,
    "Expected the application to display the login page",
  );

  assert.equal(
    new URL(await driver.getCurrentUrl()).pathname,
    expectedPath,
    "User should be redirected to the login route",
  );

  assert.equal(
    await loginPage.isInventoryDisplayed(),
    false,
    "Inventory must not be visible after authentication is cleared",
  );
}

describe("Session Management - Authenticated User", function () {
  this.timeout(45000);

  const session = useTestSession();

  it("TC_SESSION_001 - preserves the authenticated session after inventory refresh", async function () {
    const { driver, loginPage, inventoryPage } = session;

    // Act
    await driver.navigate().refresh();

    await driver.wait(
      async () =>
        new URL(await driver.getCurrentUrl()).pathname.endsWith("/inventory.html"),
      config.timeouts.explicit,
      "Authenticated user should remain on the inventory route after refresh",
    );

    await inventoryPage.waitUntilLoaded();

    // Assert
    assert.equal(
      await loginPage.isInventoryDisplayed(),
      true,
      "Inventory should remain accessible while the session is active",
    );
  });

  it("TC_SESSION_002 - keeps the user logged out after refreshing the login page", async function () {
    const { driver, loginPage } = session;
    const menuPage = new MenuPage(driver);

    // Act
    await menuPage.openMenu();
    await menuPage.clickLogout();
    await waitForLoginPage(driver, loginPage);

    await driver.navigate().refresh();

    // Assert
    await waitForLoginPage(driver, loginPage);
  });

  it("TC_SESSION_003 - does not restore authenticated access after browser Back and refresh", async function () {
    const { driver, loginPage } = session;
    const menuPage = new MenuPage(driver);

    // Act
    await menuPage.openMenu();
    await menuPage.clickLogout();
    await waitForLoginPage(driver, loginPage);

    await driver.navigate().back();
    await driver.navigate().refresh();

    // Assert
    await waitForLoginPage(driver, loginPage);
  });

  it("TC_SESSION_004 - requires login after browser authentication data is cleared", async function () {
    const { driver, loginPage } = session;

    // Act
    await driver.executeScript(
      "window.localStorage.clear(); window.sessionStorage.clear();",
    );

    await driver.manage().deleteAllCookies();
    await driver.navigate().refresh();

    // Assert
    await waitForLoginPage(driver, loginPage);
  });
});

describe("Session Management - Unauthenticated Access", function () {
  this.timeout(45000);

  const session = useTestSession({ authenticated: false });

  it("TC_SESSION_005 - redirects unauthenticated users away from the protected inventory URL", async function () {
    const { driver, loginPage } = session;
    const inventoryUrl = new URL("inventory.html", config.baseUrl).href;

    // Act
    await driver.get(inventoryUrl);

    // Assert
    await waitForLoginPage(driver, loginPage);
  });
});

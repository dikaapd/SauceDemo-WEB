const { describe, it, before, beforeEach, afterEach } = require("mocha");
const { By, until } = require("selenium-webdriver");
const assert = require("node:assert/strict");

const config = require("../../config/config");
const createDriver = require("../../config/driver");
const MenuPage = require("../../pages/MenuPage");
const { loginAsStandardUser } = require("../../utils/testSession");
const { captureScreenshotAndQuit } = require("../../utils/testLifecycle");

describe("Navigation Menu - SauceDemo", function () {
  this.timeout(45000);

  let driver;
  let inventoryPage;
  let menuPage;

  before(function () {
    config.validateCredentials();
  });

  beforeEach(async function () {
    driver = await createDriver();
    const session = await loginAsStandardUser(driver);
    inventoryPage = session.inventoryPage;
    menuPage = new MenuPage(driver);
  });

  afterEach(async function () {
    const currentDriver = driver;
    driver = null;
    await captureScreenshotAndQuit(currentDriver, this.currentTest);
  });

  // TC_CATALOG_001
  it("berhasil membuka menu navigasi", async function () {
    await menuPage.openMenu();

    for (const locator of [
      menuPage.allItemsLink,
      menuPage.aboutLink,
      menuPage.logoutLink,
      menuPage.resetAppStateLink,
    ]) {
      assert.equal(await menuPage.isMenuItemDisplayed(locator), true);
    }
  });

  // TC_CATALOG_002
  it("berhasil memilih menu All Items", async function () {
    await menuPage.openMenu();
    await menuPage.clickAllItems();

    assert.match(await driver.getCurrentUrl(), /\/inventory\.html$/);
    assert.equal(await inventoryPage.getProductCount(), 6);
  });

  // TC_CATALOG_003
  it("Reset App State berhasil mengosongkan cart", async function () {
    await inventoryPage.addProductToCart("Sauce Labs Backpack");
    await inventoryPage.waitForCartBadgeCount(1);

    await menuPage.openMenu();
    await menuPage.clickResetAppState();
    await inventoryPage.waitForCartBadgeCount(0);

    assert.equal(await inventoryPage.getCartBadgeCount(), 0);
  });

  // TC_CATALOG_004
  it("berhasil mengurutkan produk berdasarkan nama Z-A", async function () {
    await inventoryPage.sortProducts("za");

    assert.equal(await inventoryPage.getSelectedSortValue(), "za");
    assert.deepEqual(await inventoryPage.getProductNames(), [
      "Test.allTheThings() T-Shirt (Red)",
      "Sauce Labs Onesie",
      "Sauce Labs Fleece Jacket",
      "Sauce Labs Bolt T-Shirt",
      "Sauce Labs Bike Light",
      "Sauce Labs Backpack",
    ]);
  });

  // TC_CATALOG_005
  it("menu dapat dibuka dan ditutup", async function () {
    await menuPage.openMenu();
    assert.equal(await menuPage.isMenuItemDisplayed(menuPage.allItemsLink), true);

    await menuPage.closeMenu();
    assert.equal(await menuPage.isMenuItemDisplayed(menuPage.allItemsLink), false);
  });

  // TC_CATALOG_006
  it("berhasil membuka halaman About", async function () {
    await menuPage.openMenu();
    const originalWindow = await driver.getWindowHandle();

    await menuPage.clickAbout();

    await driver.wait(async () => {
      const handles = await driver.getAllWindowHandles();

      if (handles.length > 1) {
        return true;
      }

      return (await driver.getCurrentUrl()).includes("saucelabs.com");
    }, 15000);

    const handles = await driver.getAllWindowHandles();
    const newWindow = handles.find((handle) => handle !== originalWindow);

    if (newWindow) {
      await driver.switchTo().window(newWindow);
    }

    await driver.wait(until.urlContains("saucelabs.com"), 15000);

    assert.match(await driver.getCurrentUrl(), /saucelabs\.com/);
  });

  // TC_CATALOG_007
  it("berhasil logout melalui menu navigasi", async function () {
    await menuPage.openMenu();
    await menuPage.clickLogout();

    await driver.wait(
      until.elementLocated(By.id("login-button")),
      config.timeouts.explicit,
    );

    const currentUrl = new URL(await driver.getCurrentUrl());
    assert.equal(currentUrl.pathname, "/");
    assert.equal(await driver.findElement(By.id("login-button")).isDisplayed(), true);
  });

  // TC_CATALOG_008
  it("TC_CATALOG_008 - resets product button state after Reset App State [KNOWN_BUG]", async function () {
    const productName = "Sauce Labs Backpack";

    // Arrange
    await inventoryPage.addProductToCart(productName);
    await inventoryPage.waitForCartBadgeCount(1);

    const initialButtonText = await inventoryPage.getProductButtonText(productName);

    assert.equal(
      initialButtonText,
      "Remove",
      "Product button should display Remove before resetting app state",
    );

    // Act
    await menuPage.openMenu();
    await menuPage.clickResetAppState();

    // Assert cart state
    await inventoryPage.waitForCartBadgeCount(0);

    assert.equal(
      await inventoryPage.getCartBadgeCount(),
      0,
      "Shopping cart badge should be cleared after resetting app state",
    );

    // Wait for the product button state to update
    try {
      await driver.wait(
        async () =>
          (await inventoryPage.getProductButtonText(productName)) === "Add to cart",
        config.timeouts.explicit,
      );
    } catch (error) {
      if (error.name !== "TimeoutError") {
        throw error;
      }
    }

    // Assert final product button state
    const actualButtonText = await inventoryPage.getProductButtonText(productName);

    assert.equal(
      actualButtonText,
      "Add to cart",
      `Product button state mismatch after Reset App State. ` +
        `Product: ${productName}. ` +
        `Actual: ${actualButtonText}`,
    );
  });

  // TC_CATALOG_009
  it("TC_CATALOG_009 - restores product button state after refreshing the page", async function () {
    const productName = "Sauce Labs Backpack";

    // Arrange
    await inventoryPage.addProductToCart(productName);
    await inventoryPage.waitForCartBadgeCount(1);

    assert.equal(
      await inventoryPage.getProductButtonText(productName),
      "Remove",
      "Product button should display Remove after adding to cart",
    );

    // Act
    await menuPage.openMenu();
    await menuPage.clickResetAppState();

    await inventoryPage.waitForCartBadgeCount(0);

    await driver.navigate().refresh();

    await inventoryPage.waitUntilLoaded();

    // Assert
    await driver.wait(
      async () =>
        (await inventoryPage.getProductButtonText(productName)) === "Add to cart",
      config.timeouts.explicit,
      "Product button state was not restored after page refresh",
    );

    assert.equal(
      await inventoryPage.getProductButtonText(productName),
      "Add to cart",
      "Product button should display Add to cart after refreshing",
    );

    assert.equal(
      await inventoryPage.getCartBadgeCount(),
      0,
      "Shopping cart should remain empty after refreshing",
    );
  });
});

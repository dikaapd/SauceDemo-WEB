const { describe, it, before, beforeEach } = require("mocha");
const { until } = require("selenium-webdriver");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

const config = require("../../config/config");

const { PRODUCTS } = require("../../fixtures/productData");

const {
  CHECKOUT_CUSTOMER,
  CHECKOUT_EDGE_CASES,
  CHECKOUT_MESSAGES,
} = require("../../fixtures/checkoutData");

const { useTestSession } = require("../../utils/testHooks");

const { getPdfSnapshot, waitForDownloadedPdf } = require("../../utils/pdfHelper");

// ==================================================
// TEST DATA & CONFIGURATION
// ==================================================

const PRODUCT = PRODUCTS.BACKPACK;
const DOWNLOAD_DIR = config.paths.orderDownloads;
const TEST_TIMEOUT = 60000;

// ==================================================
// CHECKOUT NAVIGATION HELPERS
// ==================================================

async function waitForPage(driver, pathname) {
  await driver.wait(
    until.urlIs(new URL(pathname, config.baseUrl).href),
    config.timeouts.explicit,
    `Expected page: ${pathname}`,
  );
}

async function openCheckoutInformation({ driver, cartPage, checkoutPage }) {
  await cartPage.clickCheckout();

  await waitForPage(driver, "/checkout-step-one.html");

  await checkoutPage.waitForInformationPage();
}

async function openCheckoutOverview({ driver, checkoutPage }) {
  await checkoutPage.continue();

  await waitForPage(driver, "/checkout-step-two.html");

  await checkoutPage.waitForOverview();
}

async function completeCheckout({ driver, checkoutPage }) {
  await checkoutPage.finishOrder();

  await waitForPage(driver, "/checkout-complete.html");

  await checkoutPage.waitForComplete();

  assert.equal(
    await checkoutPage.getCompleteHeader(),
    CHECKOUT_MESSAGES.SUCCESS,
    "Incorrect order confirmation message",
  );
}

// ==================================================
// CHECKOUT FORM HELPERS
// ==================================================

async function fillCheckoutForm(checkoutPage, overrides = {}) {
  const { firstName, lastName, postalCode } = {
    ...CHECKOUT_CUSTOMER,
    ...overrides,
  };

  await checkoutPage.fillInformation(firstName, lastName, postalCode);
}

async function assertRequiredFieldError(session, field, expectedError) {
  const { driver, checkoutPage } = session;
  await openCheckoutInformation(session);
  await fillCheckoutForm(checkoutPage, { [field]: "" });
  await checkoutPage.continue();

  assert.equal(await checkoutPage.getErrorMessage(), expectedError);
  assert.equal(
    new URL(await driver.getCurrentUrl()).pathname,
    "/checkout-step-one.html",
    `Checkout should stay on the information page when ${field} is empty`,
  );
}

async function getCheckoutFormValues({ driver, checkoutPage }) {
  const locators = [
    checkoutPage.firstNameInput,
    checkoutPage.lastNameInput,
    checkoutPage.postalCodeInput,
  ];

  return Promise.all(
    locators.map(async (locator) => {
      const element = await driver.findElement(locator);

      return element.getAttribute("value");
    }),
  );
}

// ==================================================
// ORDER VALIDATION HELPERS
// ==================================================

function toCents(amount) {
  assert.ok(Number.isFinite(amount) && amount >= 0, `Invalid monetary amount: ${amount}`);

  return Math.round(amount * 100);
}

function assertCheckoutTotals({ subtotal, tax, total }, products) {
  const expectedSubtotal = products.reduce(
    (sum, product) => sum + toCents(product.price),
    0,
  );

  assert.equal(toCents(subtotal), expectedSubtotal, "Incorrect order subtotal");

  assert.equal(
    toCents(total),
    expectedSubtotal + toCents(tax),
    "Order total should equal subtotal plus tax",
  );
}

async function prepareOrder(session) {
  const { cartPage, checkoutPage } = session;

  // Validate cart contents
  assert.deepEqual(
    await cartPage.getProductNames(),
    [PRODUCT.name],
    "Incorrect product in shopping cart",
  );

  assert.deepEqual(
    await cartPage.getProductPrices(),
    [PRODUCT.price],
    "Incorrect product price in shopping cart",
  );

  // Complete customer information
  await openCheckoutInformation(session);
  await fillCheckoutForm(checkoutPage);
  await openCheckoutOverview(session);

  // Validate order summary
  assert.deepEqual(
    await checkoutPage.getSummaryProductNames(),
    [PRODUCT.name],
    "Incorrect product in checkout overview",
  );

  assertCheckoutTotals(await checkoutPage.getOrderTotals(), [PRODUCT]);
}

// ==================================================
// SUITE 1: CHECKOUT WITH PRODUCTS
// ==================================================

describe("Checkout - SauceDemo", function () {
  this.timeout(TEST_TIMEOUT);

  const session = useTestSession();

  before(function () {
    config.validateCheckoutInfo();
  });

  beforeEach(async function () {
    const { inventoryPage, cartPage } = session;

    await inventoryPage.addProductToCart(PRODUCT.name);

    await inventoryPage.waitForCartBadgeCount(1);

    await cartPage.openCart();
  });

  it("TC_CHECKOUT_001 - completes checkout with valid customer information", async function () {
    await prepareOrder(session);
    await completeCheckout(session);
  });

  it("TC_CHECKOUT_002 - rejects checkout with an empty first name", async function () {
    await assertRequiredFieldError(
      session,
      "firstName",
      CHECKOUT_MESSAGES.FIRST_NAME_REQUIRED,
    );
  });

  it("TC_CHECKOUT_003 - rejects checkout with an empty last name", async function () {
    await assertRequiredFieldError(
      session,
      "lastName",
      CHECKOUT_MESSAGES.LAST_NAME_REQUIRED,
    );
  });

  it("TC_CHECKOUT_004 - rejects checkout with an empty postal code", async function () {
    await assertRequiredFieldError(
      session,
      "postalCode",
      CHECKOUT_MESSAGES.POSTAL_CODE_REQUIRED,
    );
  });

  // TC_CHECKOUT_005
  it("TC_CHECKOUT_005 - cancels checkout and preserves cart contents", async function () {
    const { driver, cartPage, checkoutPage } = session;

    // Arrange
    await openCheckoutInformation(session);

    // Act
    await checkoutPage.cancel();

    await waitForPage(driver, "/cart.html");

    // Assert
    assert.deepEqual(
      await cartPage.getProductNames(),
      [PRODUCT.name],
      "Cart contents should be preserved after cancelling checkout",
    );
  });

  // TC_CHECKOUT_007
  it("TC_CHECKOUT_007 - accepts special characters in customer name fields", async function () {
    const { driver, checkoutPage } = session;
    const customer = CHECKOUT_EDGE_CASES.SPECIAL_CHARACTERS;

    // Arrange
    await openCheckoutInformation(session);
    await fillCheckoutForm(checkoutPage, customer);

    // Assert entered values are retained exactly
    assert.deepEqual(await getCheckoutFormValues(session), [
      customer.firstName,
      customer.lastName,
      customer.postalCode,
    ]);

    // Act
    await openCheckoutOverview(session);

    // Assert checkout can proceed with punctuation in customer names
    assert.equal(
      new URL(await driver.getCurrentUrl()).pathname,
      "/checkout-step-two.html",
      "Checkout should proceed with valid non-empty customer information",
    );
    assert.deepEqual(await checkoutPage.getSummaryProductNames(), [PRODUCT.name]);
  });

  // TC_CHECKOUT_008
  it("TC_CHECKOUT_008 - rejects a whitespace-only first name", async function () {
    const { driver, checkoutPage } = session;

    // Arrange
    await openCheckoutInformation(session);
    await fillCheckoutForm(checkoutPage, {
      firstName: CHECKOUT_EDGE_CASES.WHITESPACE_ONLY_FIRST_NAME,
    });

    // Act
    await checkoutPage.continue();

    // Wait until the application either displays validation or leaves the form.
    await driver.wait(
      async () =>
        (await checkoutPage.isDisplayed(checkoutPage.errorMessage)) ||
        new URL(await driver.getCurrentUrl()).pathname !== "/checkout-step-one.html",
      config.timeouts.explicit,
      "Checkout validation outcome was not displayed",
    );

    // Assert whitespace-only input should be treated as empty
    assert.equal(
      new URL(await driver.getCurrentUrl()).pathname,
      "/checkout-step-one.html",
      "Checkout must not proceed when the first name contains only whitespace",
    );
    assert.equal(
      await checkoutPage.getErrorMessage(),
      CHECKOUT_MESSAGES.FIRST_NAME_REQUIRED,
      "Whitespace-only first name should trigger the required-field message",
    );
  });

  // TC_CHECKOUT_009
  it("TC_CHECKOUT_009 - verifies multi-product totals and clears the cart after checkout", async function () {
    const { cartPage, checkoutPage, inventoryPage } = session;
    const products = [PRODUCT, PRODUCTS.BIKE_LIGHT, PRODUCTS.ONESIE];

    // Arrange: the suite setup already added the backpack.
    await cartPage.continueShopping();
    await inventoryPage.addProductToCart(PRODUCTS.BIKE_LIGHT.name);
    await inventoryPage.addProductToCart(PRODUCTS.ONESIE.name);
    await cartPage.openCart();

    assert.deepEqual(
      await cartPage.getProductNames(),
      products.map((product) => product.name),
      "Cart should contain the three expected products",
    );

    // Act
    await openCheckoutInformation(session);
    await fillCheckoutForm(checkoutPage);
    await openCheckoutOverview(session);

    // Assert
    assert.deepEqual(
      await checkoutPage.getSummaryProductNames(),
      products.map((product) => product.name),
      "Checkout overview should contain all selected products",
    );
    assertCheckoutTotals(await checkoutPage.getOrderTotals(), products);

    await completeCheckout(session);
    await checkoutPage.backToProducts();
    await inventoryPage.waitUntilLoaded();
    assert.equal(
      await inventoryPage.hasCartBadge(),
      false,
      "Cart badge should disappear after completing the order",
    );

    await cartPage.openCart();
    assert.equal(
      await cartPage.getProductCount(),
      0,
      "The cart should contain no items after completing the order",
    );
  });

  // TC_CHECKOUT_010
  it("TC_CHECKOUT_010 - preserves cart contents when checkout is cancelled from the overview", async function () {
    const { driver, cartPage, checkoutPage, inventoryPage } = session;

    // Arrange
    await openCheckoutInformation(session);
    await fillCheckoutForm(checkoutPage);
    await openCheckoutOverview(session);

    // Act
    await checkoutPage.cancel();
    await waitForPage(driver, "/inventory.html");

    // Assert inventory state and cart contents remain synchronized
    assert.equal(
      await inventoryPage.getProductButtonText(PRODUCT.name),
      "Remove",
      "The product should remain selected after cancelling from checkout overview",
    );
    assert.equal(
      await inventoryPage.getCartBadgeCount(),
      1,
      "Cart badge should retain the existing product",
    );

    await cartPage.openCart();

    assert.deepEqual(
      await cartPage.getProductNames(),
      [PRODUCT.name],
      "Cart contents should be preserved after cancelling checkout overview",
    );
    assert.deepEqual(await cartPage.getProductPrices(), [PRODUCT.price]);
  });

  it("TC_CHECKOUT_011 - completes the original order after correcting a missing postal code", async function () {
    const { checkoutPage } = session;
    await openCheckoutInformation(session);
    await fillCheckoutForm(checkoutPage, { postalCode: "" });
    await checkoutPage.continue();

    assert.equal(
      await checkoutPage.getErrorMessage(),
      CHECKOUT_MESSAGES.POSTAL_CODE_REQUIRED,
    );
    assert.deepEqual(
      await getCheckoutFormValues(session),
      [CHECKOUT_CUSTOMER.firstName, CHECKOUT_CUSTOMER.lastName, ""],
      "Customer names should be preserved after postal code validation",
    );

    await checkoutPage.type(checkoutPage.postalCodeInput, CHECKOUT_CUSTOMER.postalCode);
    await openCheckoutOverview(session);
    assert.deepEqual(
      await checkoutPage.getSummaryProductNames(),
      [PRODUCT.name],
      "The original product should remain in the order after correcting the postal code",
    );
    await completeCheckout(session);
  });

  it("TC_CHECKOUT_012 - completes the revised order after cancelling checkout and removing a product", async function () {
    const { driver, cartPage, checkoutPage, inventoryPage } = session;
    const removedProduct = PRODUCTS.BIKE_LIGHT;

    await cartPage.continueShopping();
    await inventoryPage.addProductToCart(removedProduct.name);
    await cartPage.openCart();
    await openCheckoutInformation(session);
    await fillCheckoutForm(checkoutPage);
    await openCheckoutOverview(session);
    assert.deepEqual(
      await checkoutPage.getSummaryProductNames(),
      [PRODUCT.name, removedProduct.name],
      "Both selected products should appear before cancellation",
    );
    assertCheckoutTotals(await checkoutPage.getOrderTotals(), [PRODUCT, removedProduct]);

    await checkoutPage.cancel();
    await waitForPage(driver, "/inventory.html");
    await cartPage.openCart();
    await cartPage.removeProduct(removedProduct.name);

    // Recheck the backpack and its price in the cart and on the new overview.
    await prepareOrder(session);
    await completeCheckout(session);
  });

  // TC_PDF_001
  it("TC_PDF_001 - downloads a PDF order confirmation", async function () {
    const { checkoutPage } = session;

    // Arrange
    await prepareOrder(session);
    await completeCheckout(session);

    const previousSnapshot = await getPdfSnapshot(DOWNLOAD_DIR);

    // Act
    await checkoutPage.clickGeneratePdfOrder();

    const downloadedPdf = await waitForDownloadedPdf(DOWNLOAD_DIR, previousSnapshot, {
      timeout: config.timeouts.download,
    });

    // Assert
    const stats = await fs.stat(downloadedPdf);

    assert.ok(stats.isFile() && stats.size >= 5, "Invalid downloaded PDF file");
  });
});

// ==================================================
// SUITE 2: CHECKOUT WITH AN EMPTY CART
// ==================================================

describe("Empty Cart Checkout - SauceDemo", function () {
  this.timeout(TEST_TIMEOUT);

  const session = useTestSession();

  before(function () {
    config.validateCheckoutInfo();
  });

  beforeEach(async function () {
    await session.cartPage.openCart();
  });

  // Characterization test: documents observed behavior,
  // not a confirmed business requirement.

  // TC_CHECKOUT_006
  it("TC_CHECKOUT_006 - documents successful checkout with an empty cart [OBSERVED_BEHAVIOR]", async function () {
    const { cartPage, checkoutPage } = session;

    // Arrange
    assert.equal(await cartPage.isEmpty(), true, "Cart should initially be empty");

    await openCheckoutInformation(session);

    await fillCheckoutForm(checkoutPage);

    // Assert customer information
    assert.deepEqual(await getCheckoutFormValues(session), [
      CHECKOUT_CUSTOMER.firstName,
      CHECKOUT_CUSTOMER.lastName,
      CHECKOUT_CUSTOMER.postalCode,
    ]);

    // Act
    await openCheckoutOverview(session);

    // Assert empty order summary
    assert.deepEqual(await checkoutPage.getSummaryProductNames(), []);

    assert.deepEqual(await checkoutPage.getOrderTotals(), {
      subtotal: 0,
      tax: 0,
      total: 0,
    });

    await completeCheckout(session);
  });
});

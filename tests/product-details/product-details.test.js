const { describe, it } = require("mocha");
const assert = require("node:assert/strict");

const { PRODUCTS, EXPECTED_PRODUCT_COUNT } = require("../../fixtures/productData");
const ProductDetailsPage = require("../../pages/ProductDetailsPage");
const { useTestSession } = require("../../utils/testHooks");

const { BACKPACK } = PRODUCTS;

describe("Product Details - SauceDemo", function () {
  this.timeout(45000);

  const session = useTestSession();

  it("TC_PRODUCT_DETAIL_001 - opens product details and loads the product image", async function () {
    const { driver, inventoryPage } = session;
    const productDetailsPage = new ProductDetailsPage(driver);

    await inventoryPage.openProductDetails(BACKPACK.name);
    await productDetailsPage.waitUntilLoaded();

    const currentUrl = new URL(await driver.getCurrentUrl());

    assert.equal(currentUrl.pathname, "/inventory-item.html");
    assert.ok(
      currentUrl.searchParams.has("id"),
      "Product details URL should include the product identifier",
    );
    assert.equal(await productDetailsPage.isDetailsDisplayed(), true);
    assert.equal(
      await productDetailsPage.isProductImageLoaded(),
      true,
      "Product image should be visible and fully loaded",
    );
  });

  it("TC_PRODUCT_DETAIL_002 - displays the correct product name and a non-empty description", async function () {
    const { driver, inventoryPage } = session;
    const productDetailsPage = new ProductDetailsPage(driver);

    await inventoryPage.openProductDetails(BACKPACK.name);

    assert.equal(await productDetailsPage.getProductName(), BACKPACK.name);

    const description = await productDetailsPage.getProductDescription();

    assert.ok(description.trim().length > 0, "Product description should not be empty");
  });

  it("TC_PRODUCT_DETAIL_003 - displays the correct product price", async function () {
    const { driver, inventoryPage } = session;
    const productDetailsPage = new ProductDetailsPage(driver);

    await inventoryPage.openProductDetails(BACKPACK.name);

    assert.equal(await productDetailsPage.getProductPrice(), BACKPACK.price);
  });

  it("TC_PRODUCT_DETAIL_004 - adds a product to the cart from its details page", async function () {
    const { driver, inventoryPage, cartPage } = session;
    const productDetailsPage = new ProductDetailsPage(driver);

    await inventoryPage.openProductDetails(BACKPACK.name);
    await productDetailsPage.addToCart();

    assert.equal(await productDetailsPage.getActionButtonText(), "Remove");
    assert.equal(await productDetailsPage.getCartBadgeCount(), 1);

    await cartPage.openCart();

    assert.deepEqual(await cartPage.getProductNames(), [BACKPACK.name]);
  });

  it("TC_PRODUCT_DETAIL_005 - returns to inventory from the product details page", async function () {
    const { driver, inventoryPage } = session;
    const productDetailsPage = new ProductDetailsPage(driver);

    await inventoryPage.openProductDetails(BACKPACK.name);
    await productDetailsPage.clickBackToProducts();

    assert.equal(new URL(await driver.getCurrentUrl()).pathname, "/inventory.html");
    assert.equal(await inventoryPage.getProductCount(), EXPECTED_PRODUCT_COUNT);
    assert.ok((await inventoryPage.getProductNames()).includes(BACKPACK.name));
  });
});

const { describe, it } = require("mocha");
const assert = require("node:assert/strict");

const { PRODUCTS } = require("../../fixtures/productData");
const { useTestSession } = require("../../utils/testHooks");

const { BACKPACK, BIKE_LIGHT, ONESIE } = PRODUCTS;

describe("Shopping Cart - SauceDemo", function () {
  this.timeout(45000);

  const session = useTestSession();

  async function addProducts(...products) {
    for (const product of products) {
      await session.inventoryPage.addProductToCart(product.name);
    }

    await session.inventoryPage.waitForCartBadgeCount(products.length);
  }

  it("TC_CART_001 - adds a single product", async function () {
    const { cartPage, inventoryPage } = session;

    await addProducts(BACKPACK);
    await cartPage.openCart();

    assert.deepEqual(await cartPage.getProductNames(), [BACKPACK.name]);

    assert.equal(await inventoryPage.getCartBadgeCount(), 1);
  });

  it("TC_CART_002 - adds multiple products", async function () {
    const { cartPage, inventoryPage } = session;

    await addProducts(BACKPACK, BIKE_LIGHT, ONESIE);
    await cartPage.openCart();

    assert.deepEqual(
      (await cartPage.getProductNames()).sort(),
      [BACKPACK.name, BIKE_LIGHT.name, ONESIE.name].sort(),
    );

    assert.equal(await cartPage.getProductCount(), 3);
    assert.equal(await inventoryPage.getCartBadgeCount(), 3);
  });

  it("TC_CART_003 - removes a product from cart", async function () {
    const { cartPage, inventoryPage } = session;

    await addProducts(BACKPACK);
    await cartPage.openCart();
    await cartPage.removeProduct(BACKPACK.name);

    await inventoryPage.waitForCartBadgeCount(0);

    assert.equal(await cartPage.isEmpty(), true);
    assert.equal(await inventoryPage.getCartBadgeCount(), 0);
  });

  it("TC_CART_004 - removes a product from inventory", async function () {
    const { cartPage, inventoryPage } = session;

    await addProducts(BACKPACK);

    await inventoryPage.removeProductFromCart(BACKPACK.name);

    await inventoryPage.waitForCartBadgeCount(0);
    await cartPage.openCart();

    assert.equal(await cartPage.isEmpty(), true);
  });

  it("TC_CART_005 - displays an empty cart", async function () {
    const { cartPage, inventoryPage } = session;

    await cartPage.openCart();

    assert.deepEqual(await cartPage.getProductNames(), []);
    assert.equal(await cartPage.getProductCount(), 0);
    assert.equal(await inventoryPage.getCartBadgeCount(), 0);
  });

  it("TC_CART_006 - preserves cart after page refresh", async function () {
    const { driver, cartPage, inventoryPage } = session;

    await addProducts(BACKPACK, BIKE_LIGHT);
    await cartPage.openCart();

    await driver.navigate().refresh();
    await cartPage.waitUntilLoaded();

    await inventoryPage.waitForCartBadgeCount(2);

    assert.deepEqual(
      (await cartPage.getProductNames()).sort(),
      [BACKPACK.name, BIKE_LIGHT.name].sort(),
    );

    assert.equal(await cartPage.getProductCount(), 2);
  });

  it("TC_CART_007 - displays the correct product price", async function () {
    const { cartPage } = session;

    await addProducts(BACKPACK);
    await cartPage.openCart();

    assert.deepEqual(await cartPage.getProductPrices(), [BACKPACK.price]);
  });

  it("TC_CART_008 - displays the correct product quantity", async function () {
    const { cartPage } = session;

    await addProducts(BACKPACK);
    await cartPage.openCart();

    assert.equal(await cartPage.getProductQuantity(BACKPACK.name), 1);
  });

  it("TC_CART_009 - preserves products after continue shopping", async function () {
    const { cartPage, inventoryPage } = session;

    await addProducts(BACKPACK);
    await cartPage.openCart();
    await cartPage.continueShopping();

    assert.equal(await inventoryPage.getProductButtonText(BACKPACK.name), "Remove");

    await cartPage.openCart();

    assert.deepEqual(await cartPage.getProductNames(), [BACKPACK.name]);
  });

  it("TC_CART_010 - removes only the selected product", async function () {
    const { cartPage, inventoryPage } = session;

    await addProducts(BACKPACK, BIKE_LIGHT);
    await cartPage.openCart();

    await cartPage.removeProduct(BACKPACK.name);
    await inventoryPage.waitForCartBadgeCount(1);

    assert.deepEqual(await cartPage.getProductNames(), [BIKE_LIGHT.name]);

    assert.equal(await cartPage.getProductCount(), 1);
  });

  it("TC_CART_011 - preserves multiple products after continuing shopping", async function () {
    const { cartPage, inventoryPage } = session;
    const products = [BACKPACK, BIKE_LIGHT, ONESIE];
    const expectedNames = products.map((product) => product.name).sort();

    await addProducts(...products);
    await cartPage.openCart();

    assert.deepEqual((await cartPage.getProductNames()).sort(), expectedNames);
    assert.equal(await cartPage.getProductCount(), products.length);

    await cartPage.continueShopping();

    for (const product of products) {
      assert.equal(await inventoryPage.getProductButtonText(product.name), "Remove");
    }

    assert.equal(await inventoryPage.getCartBadgeCount(), products.length);

    await cartPage.openCart();

    assert.deepEqual((await cartPage.getProductNames()).sort(), expectedNames);
    assert.equal(await cartPage.getProductCount(), products.length);
  });

  it("TC_CART_012 - keeps each product name associated with its correct price", async function () {
    const { cartPage } = session;
    const products = [BACKPACK, BIKE_LIGHT, ONESIE];

    await addProducts(...products);
    await cartPage.openCart();

    const names = await cartPage.getProductNames();
    const prices = await cartPage.getProductPrices();

    assert.equal(names.length, products.length);
    assert.equal(prices.length, products.length);

    const actualPriceByProduct = Object.fromEntries(
      names.map((name, index) => [name, prices[index]]),
    );
    const expectedPriceByProduct = Object.fromEntries(
      products.map((product) => [product.name, product.price]),
    );

    assert.deepEqual(actualPriceByProduct, expectedPriceByProduct);
  });

  it("TC_CART_013 - allows a removed product to be added again without duplication", async function () {
    const { cartPage, inventoryPage } = session;

    await addProducts(BACKPACK);
    await cartPage.openCart();
    await cartPage.removeProduct(BACKPACK.name);

    await inventoryPage.waitForCartBadgeCount(0);
    assert.equal(await cartPage.isEmpty(), true);

    await cartPage.continueShopping();

    assert.equal(await inventoryPage.getProductButtonText(BACKPACK.name), "Add to cart");

    await inventoryPage.addProductToCart(BACKPACK.name);
    await inventoryPage.waitForCartBadgeCount(1);

    await cartPage.openCart();

    assert.deepEqual(await cartPage.getProductNames(), [BACKPACK.name]);
    assert.equal(await cartPage.getProductCount(), 1);
    assert.equal(await cartPage.getProductQuantity(BACKPACK.name), 1);
  });

  it("TC_CART_014 - removes all products sequentially and hides the cart badge", async function () {
    const { cartPage, inventoryPage } = session;
    const products = [BACKPACK, BIKE_LIGHT, ONESIE];

    await addProducts(...products);
    await cartPage.openCart();

    for (let index = 0; index < products.length; index += 1) {
      await cartPage.removeProduct(products[index].name);

      const expectedRemainingCount = products.length - index - 1;

      await inventoryPage.waitForCartBadgeCount(expectedRemainingCount);

      assert.equal(
        await cartPage.getProductCount(),
        expectedRemainingCount,
        "Cart item count should decrease after each removal",
      );
    }

    assert.equal(await cartPage.isEmpty(), true);
    assert.equal(await inventoryPage.getCartBadgeCount(), 0);
    assert.equal(await inventoryPage.hasCartBadge(), false);
  });

  it("TC_CART_015 - preserves all cart items after consecutive page refreshes", async function () {
    const { driver, cartPage, inventoryPage } = session;
    const products = [BACKPACK, BIKE_LIGHT, ONESIE];
    const expectedNames = products.map((product) => product.name).sort();

    await addProducts(...products);
    await cartPage.openCart();

    for (let refresh = 0; refresh < 2; refresh += 1) {
      await driver.navigate().refresh();
      await cartPage.waitUntilLoaded();
      await inventoryPage.waitForCartBadgeCount(products.length);

      assert.deepEqual((await cartPage.getProductNames()).sort(), expectedNames);
      assert.equal(await cartPage.getProductCount(), products.length);
    }
  });
});

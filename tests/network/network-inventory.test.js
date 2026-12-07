const { describe, it } = require("mocha");
const assert = require("node:assert/strict");

const {
  PRODUCTS,
  SORT_OPTIONS,
  EXPECTED_PRODUCT_COUNT,
} = require("../../fixtures/productData");

const { useTestSession } = require("../../utils/testHooks");

const productList = Object.values(PRODUCTS);

const expectedNames = productList.map((product) => product.name).sort();

const expectedPrices = productList.map((product) => product.price).sort((a, b) => a - b);

const sortingCases = [
  {
    id: "TC_PRODUCT_003",
    title: "sorts products by name A-Z",
    option: SORT_OPTIONS.NAME_ASC,
    method: "getProductNames",
    expected: expectedNames,
  },
  {
    id: "TC_PRODUCT_004",
    title: "sorts products by name Z-A",
    option: SORT_OPTIONS.NAME_DESC,
    method: "getProductNames",
    expected: [...expectedNames].reverse(),
  },
  {
    id: "TC_PRODUCT_005",
    title: "sorts products by price low to high",
    option: SORT_OPTIONS.PRICE_ASC,
    method: "getProductPrices",
    expected: expectedPrices,
  },
  {
    id: "TC_PRODUCT_006",
    title: "sorts products by price high to low",
    option: SORT_OPTIONS.PRICE_DESC,
    method: "getProductPrices",
    expected: [...expectedPrices].reverse(),
  },
];

describe("Inventory - SauceDemo", function () {
  this.timeout(45000);

  const session = useTestSession();

  it("TC_PRODUCT_001 - displays inventory after login", async function () {
    const { driver, inventoryPage } = session;

    assert.equal(new URL(await driver.getCurrentUrl()).pathname, "/inventory.html");

    assert.ok(
      (await inventoryPage.getProductCount()) > 0,
      "Inventory should contain products",
    );
  });

  it("TC_PRODUCT_002 - displays all expected products", async function () {
    const { inventoryPage } = session;

    assert.equal(
      await inventoryPage.getProductCount(),
      EXPECTED_PRODUCT_COUNT,
      "Incorrect product count",
    );

    assert.deepEqual(
      (await inventoryPage.getProductNames()).sort(),
      expectedNames,
      "Inventory contains unexpected products",
    );
  });

  for (const testCase of sortingCases) {
    it(`${testCase.id} - ${testCase.title}`, async function () {
      const { driver, inventoryPage } = session;

      if (testCase.option === SORT_OPTIONS.NAME_ASC) {
        await inventoryPage.sortProducts(SORT_OPTIONS.NAME_DESC);
      }

      await inventoryPage.sortProducts(testCase.option);

      assert.equal(await inventoryPage.getSelectedSortValue(), testCase.option);

      await driver.wait(
        async () => {
          const actual = await inventoryPage[testCase.method]();

          return (
            actual.length === testCase.expected.length &&
            actual.every((value, index) => value === testCase.expected[index])
          );
        },
        inventoryPage.timeout,
        "Products did not reach the expected sorting order",
      );

      assert.deepEqual(await inventoryPage[testCase.method](), testCase.expected);
    });
  }

  it("TC_PRODUCT_007 - updates product state after adding to cart", async function () {
    const { inventoryPage } = session;
    const { name } = PRODUCTS.BACKPACK;

    await inventoryPage.addProductToCart(name);
    await inventoryPage.waitForCartBadgeCount(1);

    assert.equal(await inventoryPage.getProductButtonText(name), "Remove");

    assert.equal(await inventoryPage.getCartBadgeCount(), 1);
  });
});

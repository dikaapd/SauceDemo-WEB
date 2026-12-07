const { describe, it, before, beforeEach, afterEach } = require("mocha");
const assert = require("node:assert/strict");

const config = require("../../config/config");
const createDriver = require("../../config/driver");
const { loginAsStandardUser } = require("../../utils/testSession");
const { captureScreenshotAndQuit } = require("../../utils/testLifecycle");

const PRODUCT_NAMES_AZ = [
  "Sauce Labs Backpack",
  "Sauce Labs Bike Light",
  "Sauce Labs Bolt T-Shirt",
  "Sauce Labs Fleece Jacket",
  "Sauce Labs Onesie",
  "Test.allTheThings() T-Shirt (Red)",
];

const PRODUCT_NAMES_ZA = [...PRODUCT_NAMES_AZ].reverse();
const PRODUCT_PRICES_ASC = [7.99, 9.99, 15.99, 15.99, 29.99, 49.99];
const PRODUCT_PRICES_DESC = [...PRODUCT_PRICES_ASC].reverse();

describe("Product - SauceDemo", function () {
  this.timeout(30000);

  let driver;
  let inventoryPage;

  before(function () {
    config.validateCredentials();
  });

  beforeEach(async function () {
    driver = await createDriver();
    const session = await loginAsStandardUser(driver);
    inventoryPage = session.inventoryPage;
  });

  afterEach(async function () {
    const currentDriver = driver;
    driver = null;
    await captureScreenshotAndQuit(currentDriver, this.currentTest);
  });

  // TC_PRODUCT_001
  it("berhasil membuka halaman inventory", async function () {
    assert.match(
      await driver.getCurrentUrl(),
      /\/inventory\.html$/,
      "URL seharusnya mengarah ke halaman inventory.",
    );

    assert.ok((await inventoryPage.getProductCount()) > 0, "Produk seharusnya tampil.");
  });

  // TC_PRODUCT_002
  it("menampilkan 6 produk pada halaman inventory", async function () {
    assert.equal(await inventoryPage.getProductCount(), 6);
  });

  // TC_PRODUCT_003
  it("mengurutkan produk berdasarkan nama A-Z", async function () {
    // Change away from the default A-Z order before selecting A-Z again.
    await inventoryPage.sortProducts("za");
    await inventoryPage.sortProducts("az");

    assert.deepEqual(await inventoryPage.getProductNames(), PRODUCT_NAMES_AZ);
  });

  // TC_PRODUCT_004
  it("mengurutkan produk berdasarkan nama Z-A", async function () {
    await inventoryPage.sortProducts("za");

    assert.deepEqual(
      await inventoryPage.getProductNames(),
      PRODUCT_NAMES_ZA,
      "Produk seharusnya terurut Z-A.",
    );
  });

  // TC_PRODUCT_005
  it("mengurutkan harga dari rendah ke tinggi", async function () {
    await inventoryPage.sortProducts("lohi");

    assert.deepEqual(
      await inventoryPage.getProductPrices(),
      PRODUCT_PRICES_ASC,
      "Harga seharusnya terurut ascending.",
    );
  });

  // TC_PRODUCT_006
  it("mengurutkan harga dari tinggi ke rendah", async function () {
    await inventoryPage.sortProducts("hilo");

    assert.deepEqual(
      await inventoryPage.getProductPrices(),
      PRODUCT_PRICES_DESC,
      "Harga seharusnya terurut descending.",
    );
  });

  // TC_PRODUCT_007
  it("berhasil menambahkan produk ke cart", async function () {
    const productName = "Sauce Labs Backpack";

    await inventoryPage.addProductToCart(productName);
    await inventoryPage.waitForCartBadgeCount(1);

    assert.equal(await inventoryPage.getCartBadgeCount(), 1);
    assert.equal(await inventoryPage.getProductButtonText(productName), "Remove");
  });
});

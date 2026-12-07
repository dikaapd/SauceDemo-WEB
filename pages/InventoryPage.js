const { By } = require("selenium-webdriver");
const { Select } = require("selenium-webdriver/lib/select");
const BasePage = require("./BasePage");

const SORT_VALUES = new Set(["az", "za", "lohi", "hilo"]);

class InventoryPage extends BasePage {
  constructor(driver) {
    super(driver);

    this.inventoryList = By.css(".inventory_list");
    this.productCards = By.css(".inventory_item");
    this.productNames = By.css(".inventory_item_name");
    this.productPrices = By.css(".inventory_item_price");
    this.sortDropdown = By.css('[data-test="product-sort-container"]');
    this.cartBadge = By.css(".shopping_cart_badge");
  }

  async waitUntilLoaded() {
    await this.waitVisible(this.inventoryList);
  }

  async getProductCount() {
    await this.waitUntilLoaded();
    const products = await this.driver.findElements(this.productCards);
    return products.length;
  }

  async getProductNames() {
    await this.waitUntilLoaded();
    return this.getTexts(this.productNames);
  }

  async getProductPrices() {
    await this.waitUntilLoaded();
    const priceTexts = await this.getTexts(this.productPrices);

    return priceTexts.map((text) => {
      const price = Number(text.replace(/[^0-9.-]/g, ""));

      if (!Number.isFinite(price)) {
        throw new Error(`Format harga produk tidak valid: ${text}`);
      }

      return price;
    });
  }

  async sortProducts(sortValue) {
    if (!SORT_VALUES.has(sortValue)) {
      throw new Error(`Sorting value tidak valid: ${sortValue}`);
    }

    const dropdown = await this.waitVisible(this.sortDropdown);
    await new Select(dropdown).selectByValue(sortValue);

    await this.driver.wait(
      async () => {
        try {
          return (await this.getSelectedSortValue()) === sortValue;
        } catch (error) {
          if (error.name === "StaleElementReferenceError") {
            return false;
          }

          throw error;
        }
      },
      this.timeout,
      `Sorting value tidak berubah menjadi: ${sortValue}`,
    );
  }

  async getSelectedSortValue() {
    const dropdown = await this.waitVisible(this.sortDropdown);
    return dropdown.getAttribute("value");
  }

  async findProductCard(productName) {
    await this.waitUntilLoaded();
    const products = await this.driver.findElements(this.productCards);

    for (const product of products) {
      const nameElement = await product.findElement(By.css(".inventory_item_name"));
      const name = (await nameElement.getText()).trim();

      if (name === productName) {
        return product;
      }
    }

    throw new Error(`Produk tidak ditemukan: ${productName}`);
  }

  async openProductDetails(productName) {
    const product = await this.findProductCard(productName);
    const productNameElement = await product.findElement(By.css(".inventory_item_name"));

    await productNameElement.click();

    await this.driver.wait(
      async () => {
        const currentUrl = new URL(await this.driver.getCurrentUrl());
        return currentUrl.pathname.endsWith("/inventory-item.html");
      },
      this.timeout,
      `Product details page did not open for: ${productName}`,
    );

    await this.waitVisible(By.css(".inventory_details_container"));
  }

  async addProductToCart(productName) {
    const product = await this.findProductCard(productName);
    const button = await product.findElement(By.css("button"));

    const buttonText = (await button.getText()).trim();

    if (buttonText !== "Add to cart") {
      throw new Error(
        `Cannot add "${productName}" to cart. ` +
          `Unexpected button state: ${buttonText}`,
      );
    }

    await button.click();

    await this.waitForProductButtonText(productName, "Remove");
  }

  async removeProductFromCart(productName) {
    const product = await this.findProductCard(productName);
    const button = await product.findElement(By.css("button"));

    const buttonText = (await button.getText()).trim();

    if (buttonText !== "Remove") {
      throw new Error(
        `Cannot remove "${productName}" from cart. ` +
          `Unexpected button state: ${buttonText}`,
      );
    }

    await button.click();

    await this.waitForProductButtonText(productName, "Add to cart");
  }

  async getProductButtonText(productName) {
    const product = await this.findProductCard(productName);
    const button = await product.findElement(By.css("button"));
    return (await button.getText()).trim();
  }

  async waitForProductButtonText(productName, expectedText) {
    await this.driver.wait(
      async () => (await this.getProductButtonText(productName)) === expectedText,
      this.timeout,
    );
  }

  async getCartBadgeCount() {
    const [badge] = await this.driver.findElements(this.cartBadge);

    if (!badge) {
      return 0;
    }

    const count = Number((await badge.getText()).trim());

    if (!Number.isInteger(count)) {
      throw new Error("Cart badge berisi jumlah produk yang tidak valid.");
    }

    return count;
  }

  async hasCartBadge() {
    const badges = await this.driver.findElements(this.cartBadge);
    return badges.length > 0;
  }

  async waitForCartBadgeCount(expectedCount) {
    await this.driver.wait(
      async () => (await this.getCartBadgeCount()) === expectedCount,
      this.timeout,
    );
  }
}

module.exports = InventoryPage;

const { By } = require("selenium-webdriver");
const BasePage = require("./BasePage");

class ProductDetailsPage extends BasePage {
  constructor(driver) {
    super(driver);

    this.container = By.css(".inventory_details_container");
    this.productName = By.css(".inventory_details_name");
    this.productDescription = By.css(".inventory_details_desc");
    this.productPrice = By.css(".inventory_details_price");
    this.productImage = By.css(".inventory_details_img");
    this.actionButton = By.css(".inventory_details_desc_container button");
    this.backToProductsButton = By.id("back-to-products");
    this.cartBadge = By.css(".shopping_cart_badge");
  }

  async waitUntilLoaded() {
    await this.waitVisible(this.container);
    await this.waitVisible(this.productName);
    await this.waitVisible(this.productDescription);
    await this.waitVisible(this.productPrice);
  }

  async isDetailsDisplayed() {
    return this.isDisplayed(this.container);
  }

  async getProductName() {
    await this.waitUntilLoaded();
    return this.getText(this.productName);
  }

  async getProductDescription() {
    await this.waitUntilLoaded();
    return this.getText(this.productDescription);
  }

  async getProductPrice() {
    const priceText = await this.getText(this.productPrice);
    const match = priceText.match(/^\$(\d+\.\d{2})$/);

    if (!match) {
      throw new Error(`Invalid product detail price: ${priceText}`);
    }

    return Number(match[1]);
  }

  async isProductImageLoaded() {
    const image = await this.waitVisible(this.productImage);

    return this.driver.wait(
      async () =>
        this.driver.executeScript(
          "return arguments[0].complete && arguments[0].naturalWidth > 0;",
          image,
        ),
      this.timeout,
      "Product image did not finish loading",
    );
  }

  async getActionButtonText() {
    return this.getText(this.actionButton);
  }

  async addToCart() {
    const button = await this.waitClickable(this.actionButton);
    const currentText = (await button.getText()).trim();

    if (currentText !== "Add to cart") {
      throw new Error(
        `Cannot add product to cart. Unexpected button state: ${currentText}`,
      );
    }

    await button.click();

    await this.driver.wait(
      async () => (await this.getActionButtonText()) === "Remove",
      this.timeout,
      "Product action button did not change to Remove",
    );
  }

  async getCartBadgeCount() {
    const [badge] = await this.driver.findElements(this.cartBadge);

    if (!badge) {
      return 0;
    }

    const count = Number((await badge.getText()).trim());

    if (!Number.isInteger(count)) {
      throw new Error("Cart badge contains an invalid product count.");
    }

    return count;
  }

  async clickBackToProducts() {
    await this.click(this.backToProductsButton);

    await this.driver.wait(
      async () => {
        const currentUrl = new URL(await this.driver.getCurrentUrl());
        return currentUrl.pathname.endsWith("/inventory.html");
      },
      this.timeout,
      "Application did not navigate back to the inventory page",
    );
  }
}

module.exports = ProductDetailsPage;

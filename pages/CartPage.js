const { By, until } = require("selenium-webdriver");
const BasePage = require("./BasePage");

class CartPage extends BasePage {
  constructor(driver) {
    super(driver);

    this.cartLink = By.css(".shopping_cart_link");
    this.cartList = By.css(".cart_list");
    this.cartItems = By.css(".cart_item");
    this.productNames = By.css(".cart_item .inventory_item_name");
    this.productPrices = By.css(".cart_item .inventory_item_price");
    this.checkoutButton = By.id("checkout");
    this.continueShoppingButton = By.id("continue-shopping");
  }

  async openCart() {
    await this.click(this.cartLink);

    await this.driver.wait(until.urlContains("/cart.html"), this.timeout);

    await this.waitUntilLoaded();
  }

  async waitUntilLoaded() {
    await this.waitVisible(this.cartList);
  }

  async getProductNames() {
    await this.waitUntilLoaded();

    const elements = await this.driver.findElements(this.productNames);

    return Promise.all(
      elements.map(async (element) => {
        return (await element.getText()).trim();
      }),
    );
  }

  async getProductCount() {
    await this.waitUntilLoaded();

    const items = await this.driver.findElements(this.cartItems);

    return items.length;
  }

  async getProductPrices() {
    await this.waitUntilLoaded();

    const elements = await this.driver.findElements(this.productPrices);

    return Promise.all(
      elements.map(async (element) => {
        const text = (await element.getText()).trim();

        if (!/^\$\d+\.\d{2}$/.test(text)) {
          throw new Error(`Invalid product price: ${text}`);
        }

        return Number(text.slice(1));
      }),
    );
  }

  async findCartItem(productName) {
    await this.waitUntilLoaded();

    const items = await this.driver.findElements(this.cartItems);

    for (const item of items) {
      const nameElement = await item.findElement(By.css(".inventory_item_name"));

      const name = (await nameElement.getText()).trim();

      if (name === productName) {
        return item;
      }
    }

    throw new Error(`Product not found in cart: ${productName}`);
  }

  async getProductQuantity(productName) {
    const item = await this.findCartItem(productName);

    const quantityElement = await item.findElement(By.css(".cart_quantity"));

    const quantity = Number(await quantityElement.getText());

    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new Error(`Invalid product quantity: ${quantity}`);
    }

    return quantity;
  }

  async removeProduct(productName) {
    const item = await this.findCartItem(productName);
    const button = await item.findElement(By.css("button"));

    await button.click();

    await this.driver.wait(
      async () => {
        const names = await this.getProductNames();
        return !names.includes(productName);
      },
      this.timeout,
      `Product was not removed: ${productName}`,
    );
  }

  async isEmpty() {
    return (await this.getProductCount()) === 0;
  }

  async clickCheckout() {
    await this.click(this.checkoutButton);
  }

  async continueShopping() {
    await this.click(this.continueShoppingButton);

    await this.driver.wait(until.urlContains("/inventory.html"), this.timeout);
  }
}

module.exports = CartPage;

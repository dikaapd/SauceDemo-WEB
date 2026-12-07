const { By } = require("selenium-webdriver");
const BasePage = require("./BasePage");
const config = require("../config/config");

class LoginPage extends BasePage {
  constructor(driver) {
    super(driver);

    this.usernameInput = By.id("user-name");
    this.passwordInput = By.id("password");
    this.loginButton = By.id("login-button");
    this.errorMessage = By.css('[data-test="error"]');
    this.inventoryContainer = By.css(".inventory_container");
  }

  async open() {
    await this.driver.get(config.baseUrl);
  }

  async login(username = "", password = "") {
    await this.type(this.usernameInput, username);
    await this.type(this.passwordInput, password);
    await this.click(this.loginButton);
  }

  async getErrorMessage() {
    return this.getText(this.errorMessage);
  }

  async isInventoryDisplayed() {
    return this.isDisplayed(this.inventoryContainer);
  }
}

module.exports = LoginPage;

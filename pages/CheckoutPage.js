const { By } = require("selenium-webdriver");
const BasePage = require("./BasePage");

class CheckoutPage extends BasePage {
  constructor(driver) {
    super(driver);

    this.firstNameInput = By.id("first-name");
    this.lastNameInput = By.id("last-name");
    this.postalCodeInput = By.id("postal-code");
    this.continueButton = By.id("continue");
    this.cancelButton = By.id("cancel");
    this.errorMessage = By.css('[data-test="error"]');

    this.summaryContainer = By.css(".checkout_summary_container");
    this.summaryProductNames = By.css(".cart_item .inventory_item_name");
    this.subtotal = By.css(".summary_subtotal_label");
    this.tax = By.css(".summary_tax_label");
    this.total = By.css(".summary_total_label");
    this.finishButton = By.id("finish");

    this.completeContainer = By.css(".checkout_complete_container");
    this.completeHeader = By.css(".complete-header");
    this.completeText = By.css(".complete-text");
    this.backHomeButton = By.id("back-to-products");
    this.generatePdfButton = By.xpath(
      "//*[self::button or self::a][normalize-space(.)='Generate PDF order']",
    );
  }

  async waitForInformationPage() {
    await this.waitVisible(this.firstNameInput);
  }

  async fillInformation(firstName, lastName, postalCode) {
    await this.type(this.firstNameInput, firstName);
    await this.type(this.lastNameInput, lastName);
    await this.type(this.postalCodeInput, postalCode);
  }

  async continue() {
    await this.click(this.continueButton);
  }

  async getErrorMessage() {
    return this.getText(this.errorMessage);
  }

  async cancel() {
    await this.click(this.cancelButton);
  }

  async waitForOverview() {
    await this.waitVisible(this.summaryContainer);
  }

  async getSummaryProductNames() {
    await this.waitForOverview();

    const items = await this.driver.findElements(this.summaryProductNames);
    return Promise.all(items.map((item) => item.getText()));
  }

  async getSubtotal() {
    return this.getText(this.subtotal);
  }

  async getTax() {
    return this.getText(this.tax);
  }

  async getTotal() {
    return this.getText(this.total);
  }

  async getOrderTotals() {
    const [subtotal, tax, total] = await Promise.all([
      this.getSubtotal(),
      this.getTax(),
      this.getTotal(),
    ]);

    return {
      subtotal: this.parseCurrency(subtotal),
      tax: this.parseCurrency(tax),
      total: this.parseCurrency(total),
    };
  }

  parseCurrency(text) {
    const normalized = text.replace(/[^0-9.]/g, "");

    if (!normalized) {
      throw new Error(`Nilai mata uang tidak valid: ${text}`);
    }

    const amount = Number(normalized);

    if (!Number.isFinite(amount)) {
      throw new Error(`Nilai mata uang tidak valid: ${text}`);
    }

    return amount;
  }

  async finishOrder() {
    await this.click(this.finishButton);
  }

  async waitForComplete() {
    await this.waitVisible(this.completeContainer);
  }

  async getCompleteHeader() {
    return this.getText(this.completeHeader);
  }

  async getCompleteText() {
    return this.getText(this.completeText);
  }

  async backToProducts() {
    await this.click(this.backHomeButton);
  }

  async clickGeneratePdfOrder() {
    await this.click(this.generatePdfButton);
  }
}

module.exports = CheckoutPage;

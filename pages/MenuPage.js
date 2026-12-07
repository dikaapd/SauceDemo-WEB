const { By } = require("selenium-webdriver");
const BasePage = require("./BasePage");

class MenuPage extends BasePage {
  constructor(driver) {
    super(driver);

    this.openMenuButton = By.id("react-burger-menu-btn");
    this.closeMenuButton = By.id("react-burger-cross-btn");
    this.allItemsLink = By.id("inventory_sidebar_link");
    this.aboutLink = By.id("about_sidebar_link");
    this.logoutLink = By.id("logout_sidebar_link");
    this.resetAppStateLink = By.id("reset_sidebar_link");
    this.inventoryList = By.css(".inventory_list");
  }

  async openMenu() {
    await this.click(this.openMenuButton);
    await this.waitVisible(this.allItemsLink);
  }

  async closeMenu() {
    await this.click(this.closeMenuButton);

    await this.driver.wait(async () => {
      const [menuItem] = await this.driver.findElements(this.allItemsLink);

      if (!menuItem) {
        return true;
      }

      try {
        return !(await menuItem.isDisplayed());
      } catch (error) {
        if (error.name === "StaleElementReferenceError") {
          return true;
        }

        throw error;
      }
    }, this.timeout);
  }

  async isMenuItemDisplayed(locator) {
    return this.isDisplayed(locator);
  }

  async clickAllItems() {
    await this.click(this.allItemsLink);
    await this.waitVisible(this.inventoryList);
  }

  async clickAbout() {
    await this.click(this.aboutLink);
  }

  async clickLogout() {
    await this.click(this.logoutLink);
  }

  async clickResetAppState() {
    await this.click(this.resetAppStateLink);
  }
}

module.exports = MenuPage;

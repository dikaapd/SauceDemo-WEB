const DEFAULT_TIMEOUT = 10000;

class BasePage {
  constructor(driver, timeout = DEFAULT_TIMEOUT) {
    this.driver = driver;
    this.timeout = timeout;
  }

  async waitVisible(locator, timeout = this.timeout) {
    return this.driver.wait(async () => {
      const [element] = await this.driver.findElements(locator);

      if (!element) {
        return false;
      }

      try {
        return (await element.isDisplayed()) ? element : false;
      } catch (error) {
        if (error.name === "StaleElementReferenceError") {
          return false;
        }

        throw error;
      }
    }, timeout);
  }

  async waitClickable(locator, timeout = this.timeout) {
    return this.driver.wait(async () => {
      const [element] = await this.driver.findElements(locator);

      if (!element) {
        return false;
      }

      try {
        const visible = await element.isDisplayed();
        const enabled = await element.isEnabled();

        return visible && enabled ? element : false;
      } catch (error) {
        if (error.name === "StaleElementReferenceError") {
          return false;
        }

        throw error;
      }
    }, timeout);
  }

  async click(locator) {
    const element = await this.waitClickable(locator);
    await element.click();
  }

  async type(locator, value) {
    if (value === undefined || value === null) {
      throw new TypeError("Nilai input tidak boleh null atau undefined.");
    }

    const element = await this.waitVisible(locator);
    const text = String(value);

    await element.clear();

    if (text) {
      await element.sendKeys(text);
    }
  }

  async getText(locator) {
    const element = await this.waitVisible(locator);
    return (await element.getText()).trim();
  }

  async getTexts(locator) {
    return this.driver.wait(async () => {
      const elements = await this.driver.findElements(locator);

      if (elements.length === 0) {
        return false;
      }

      try {
        const texts = await Promise.all(elements.map((element) => element.getText()));

        return texts.map((text) => text.trim());
      } catch (error) {
        if (error.name === "StaleElementReferenceError") {
          return false;
        }

        throw error;
      }
    }, this.timeout);
  }

  async isDisplayed(locator) {
    const [element] = await this.driver.findElements(locator);

    if (!element) {
      return false;
    }

    try {
      return await element.isDisplayed();
    } catch (error) {
      if (error.name === "StaleElementReferenceError") {
        return false;
      }

      throw error;
    }
  }

  async getCurrentUrl() {
    return this.driver.getCurrentUrl();
  }
}

module.exports = BasePage;

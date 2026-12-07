const { describe, it } = require("mocha");
const { until } = require("selenium-webdriver");
const assert = require("node:assert/strict");

const config = require("../../config/config");
const authData = require("../../fixtures/authData");
const { useTestSession } = require("../../utils/testHooks");

const invalidCredentialsMessage =
  "Epic sadface: Username and password do not match any user in this service";

const negativeCases = [
  {
    id: "TC_LOGIN_002",
    title: "rejects a locked-out user",
    credentials: authData.lockedOutUser,
    expectedError: "Epic sadface: Sorry, this user has been locked out.",
  },
  {
    id: "TC_LOGIN_003",
    title: "rejects invalid username and password",
    credentials: authData.invalidUser,
    expectedError: invalidCredentialsMessage,
  },
  {
    id: "TC_LOGIN_004",
    title: "rejects an empty username",
    credentials: {
      username: "",
      password: authData.standardUser.password,
    },
    expectedError: "Epic sadface: Username is required",
  },
  {
    id: "TC_LOGIN_005",
    title: "rejects an empty password",
    credentials: {
      username: authData.standardUser.username,
      password: "",
    },
    expectedError: "Epic sadface: Password is required",
  },
  {
    id: "TC_LOGIN_006",
    title: "rejects an incorrect password",
    credentials: authData.incorrectPasswordUser,
    expectedError: invalidCredentialsMessage,
  },
  {
    id: "TC_LOGIN_007",
    title: "rejects empty username and password",
    credentials: {
      username: "",
      password: "",
    },
    expectedError: "Epic sadface: Username is required",
  },
  {
    id: "TC_LOGIN_008",
    title: "rejects invalid username with valid password",
    credentials: {
      username: authData.invalidUser.username,
      password: authData.standardUser.password,
    },
    expectedError: invalidCredentialsMessage,
  },
];

describe("Authentication - SauceDemo", function () {
  this.timeout(45000);

  const session = useTestSession({
    authenticated: false,
  });

  it("TC_LOGIN_001 - logs in with valid credentials", async function () {
    const { driver, loginPage } = session;
    const { username, password } = authData.standardUser;

    // Act
    await loginPage.login(username, password);

    await driver.wait(until.urlContains("/inventory.html"), config.timeouts.explicit);

    // Assert
    assert.equal(new URL(await driver.getCurrentUrl()).pathname, "/inventory.html");

    assert.equal(
      await loginPage.isInventoryDisplayed(),
      true,
      "Inventory should be displayed after successful login",
    );
  });

  for (const testCase of negativeCases) {
    it(`${testCase.id} - ${testCase.title}`, async function () {
      const { driver, loginPage } = session;
      const { username, password } = testCase.credentials;

      // Act
      await loginPage.login(username, password);

      // Assert
      assert.equal(await loginPage.getErrorMessage(), testCase.expectedError);

      assert.equal(
        new URL(await driver.getCurrentUrl()).pathname,
        "/",
        "User should remain on the login page",
      );
    });
  }
});

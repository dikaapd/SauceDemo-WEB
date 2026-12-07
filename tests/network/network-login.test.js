const { describe, it, before, after } = require("mocha");
const { until } = require("selenium-webdriver");
const assert = require("node:assert/strict");

const config = require("../../config/config");
const createDriver = require("../../config/driver");
const LoginPage = require("../../pages/LoginPage");

const { getNetworkEvents, buildNetworkRequests } = require("../../utils/networkHelper");

const TIMEOUT = config.timeouts.explicit;

// ==================================================
// NETWORK EVENT COLLECTION
// ==================================================

async function collectNetworkEventsUntilIdle(driver, capturedEvents) {
  let previousCount = -1;
  let stablePolls = 0;

  await driver.wait(
    async () => {
      const newEvents = await getNetworkEvents(driver);

      capturedEvents.push(...newEvents);

      const resourcesLoaded = await driver.executeScript(`
      return document.readyState === "complete" &&
        Array.from(document.images).every(image => image.complete);
    `);

      if (capturedEvents.length === previousCount) {
        stablePolls++;
      } else {
        stablePolls = 0;
      }

      previousCount = capturedEvents.length;

      return resourcesLoaded && stablePolls >= 3;
    },
    TIMEOUT,
    "Network activity tidak mencapai kondisi idle",
  );
}

// ==================================================
// NETWORK REQUEST FILTER
// ==================================================

function filterSauceDemoRequests(requests) {
  const expectedOrigin = new URL(config.baseUrl).origin;

  return requests.filter((request) => {
    if (!request.url) return false;

    try {
      return new URL(request.url).origin === expectedOrigin;
    } catch {
      return false;
    }
  });
}

// ==================================================
// NETWORK ANALYSIS
// ==================================================

function analyzeNetworkRequests(requests) {
  const apiRequests = requests.filter((request) =>
    ["XHR", "Fetch"].includes(request.type),
  );

  const httpErrors = requests.filter(
    (request) => request.status >= 400 && request.status < 600,
  );

  const failedRequests = requests.filter(
    (request) => request.failed && !request.canceled,
  );

  const canceledRequests = requests.filter(
    (request) => request.failed && request.canceled,
  );

  const unfinishedRequests = requests.filter(
    (request) => !request.finished && !request.failed,
  );

  return {
    apiRequests,
    httpErrors,
    failedRequests,
    canceledRequests,
    unfinishedRequests,
  };
}

// ==================================================
// NETWORK TESTING - LOGIN
// ==================================================

describe("Network Testing - Login SauceDemo", function () {
  this.timeout(30000);

  let driver;
  let loginPage;

  before(async function () {
    config.validateCredentials();

    driver = await createDriver({
      captureNetwork: true,
    });

    loginPage = new LoginPage(driver);
  });

  after(async function () {
    if (driver) {
      await driver.quit();
      driver = null;
    }
  });

  // ==================================================
  // NET-002
  // ==================================================

  it("memvalidasi aktivitas jaringan ketika pengguna login", async function () {
    // 1. Clear previous browser logs before navigation
    await getNetworkEvents(driver);

    const capturedEvents = [];

    // 2. Open login page
    await loginPage.open();

    await driver.wait(
      until.elementLocated(loginPage.loginButton),
      TIMEOUT,
      "Login page tidak berhasil dimuat",
    );

    // 3. Capture login page network events
    capturedEvents.push(...(await getNetworkEvents(driver)));

    // 4. Perform login
    await loginPage.login(config.credentials.username, config.credentials.password);

    // 5. Wait for inventory page
    await driver.wait(
      until.urlContains("/inventory.html"),
      TIMEOUT,
      "Login tidak berhasil membuka inventory",
    );

    await driver.wait(
      async () => await loginPage.isInventoryDisplayed(),
      TIMEOUT,
      "Inventory container tidak ditemukan",
    );

    // 6. Collect remaining network events
    await collectNetworkEventsUntilIdle(driver, capturedEvents);

    // 7. Build network requests
    const requests = buildNetworkRequests(capturedEvents);

    const sauceRequests = filterSauceDemoRequests(requests);

    const {
      apiRequests,
      httpErrors,
      failedRequests,
      canceledRequests,
      unfinishedRequests,
    } = analyzeNetworkRequests(sauceRequests);

    // 8. Find main document request
    const baseUrl = new URL(config.baseUrl);

    const mainRequest = sauceRequests.find((request) => {
      if (request.type !== "Document") {
        return false;
      }

      const requestUrl = new URL(request.url);

      return (
        requestUrl.origin === baseUrl.origin && requestUrl.pathname === baseUrl.pathname
      );
    });

    // 9. Display network report
    console.log("\n=== LOGIN NETWORK RESULT ===");

    console.table(
      sauceRequests.map((request) => ({
        Method: request.method || "-",
        URL: request.url || "-",
        Type: request.type || "-",
        Status: request.status ?? "Unknown",
        Failed: request.failed ?? false,
        Canceled: request.canceled ?? false,
        Finished: request.finished ?? false,
        Duration: request.durationMs ?? "-",
      })),
    );

    console.log("\n=== NETWORK SUMMARY ===");

    console.table({
      TotalRequests: sauceRequests.length,
      APIRequests: apiRequests.length,
      HTTPErrors: httpErrors.length,
      FailedRequests: failedRequests.length,
      CanceledRequests: canceledRequests.length,
      UnfinishedRequests: unfinishedRequests.length,
    });

    // 10. API request information
    console.log("\n=== API REQUEST ANALYSIS ===");

    if (apiRequests.length === 0) {
      console.log("Tidak ditemukan request XHR/Fetch pada aktivitas yang tertangkap.");
    } else {
      console.table(
        apiRequests.map((request) => ({
          Method: request.method,
          URL: request.url,
          Status: request.status ?? "Unknown",
        })),
      );
    }

    // 11. Validate network activity
    assert.ok(
      sauceRequests.length > 0,
      "Tidak ada network request SauceDemo yang berhasil dikumpulkan",
    );

    assert.ok(mainRequest, "Main document request tidak ditemukan");

    assert.equal(mainRequest.status, 200, "Main document seharusnya memberikan HTTP 200");

    assert.deepEqual(httpErrors, [], "Ditemukan HTTP error response");

    assert.deepEqual(failedRequests, [], "Ditemukan failed network request");

    assert.deepEqual(
      unfinishedRequests,
      [],
      "Masih terdapat request yang belum selesai atau belum memiliki event penyelesaian",
    );

    // 12. Validate login result
    assert.equal(
      await loginPage.isInventoryDisplayed(),
      true,
      "Login seharusnya berhasil membuka halaman inventory",
    );

    console.log("\nNET-002: PASS");
  });
});

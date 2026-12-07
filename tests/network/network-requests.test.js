const { describe, it, before, after } = require("mocha");
const { until } = require("selenium-webdriver");
const assert = require("node:assert/strict");

const config = require("../../config/config");
const createDriver = require("../../config/driver");

const {
  getNetworkEvents,
  buildNetworkRequests,
  filterRequestsByOrigin,
  getHttpErrorRequests,
  getFailedRequests,
  getNetworkSummary,
} = require("../../utils/networkHelper");

// ==================================================
// NETWORK TESTING - HOMEPAGE
// ==================================================

describe("Network Testing - SauceDemo", function () {
  this.timeout(30000);

  let driver;

  before(async function () {
    driver = await createDriver({
      captureNetwork: true,
    });
  });

  after(async function () {
    if (driver) {
      await driver.quit();
    }
  });

  // ==================================================
  // HELPER: CAPTURE HOMEPAGE REQUESTS
  // ==================================================

  async function captureHomepageRequests() {
    // Clear previous network logs
    await getNetworkEvents(driver);

    // Open SauceDemo
    await driver.get(config.baseUrl);

    await driver.wait(until.titleContains("Swag Labs"), config.timeouts.explicit);

    // Collect network events
    const events = await getNetworkEvents(driver);

    const requests = buildNetworkRequests(events);

    return filterRequestsByOrigin(requests, config.baseUrl);
  }

  // ==================================================
  // NET-001: MAIN DOCUMENT REQUEST
  // ==================================================

  it("memvalidasi request utama halaman SauceDemo", async function () {
    const requests = await captureHomepageRequests();

    const baseUrl = new URL(config.baseUrl);

    const mainRequest = requests.find((request) => {
      if (request.type !== "Document") {
        return false;
      }

      const requestUrl = new URL(request.url);

      return (
        requestUrl.origin === baseUrl.origin && requestUrl.pathname === baseUrl.pathname
      );
    });

    assert.ok(mainRequest, "Request utama halaman SauceDemo tidak ditemukan");

    assert.equal(mainRequest.method, "GET", "Main document seharusnya menggunakan GET");

    assert.equal(
      mainRequest.status,
      200,
      "Main document seharusnya mendapatkan HTTP 200",
    );

    assert.match(
      mainRequest.mimeType || "",
      /text\/html/i,
      "Response utama seharusnya berupa HTML",
    );

    assert.notEqual(mainRequest.failed, true, "Main document tidak boleh gagal");
  });

  // ==================================================
  // NET-003: HTTP ERROR RESPONSE
  // ==================================================

  it("tidak menemukan HTTP error response pada halaman utama", async function () {
    const requests = await captureHomepageRequests();

    const httpErrors = getHttpErrorRequests(requests);

    console.table(
      httpErrors.map((request) => ({
        Method: request.method,
        URL: request.url,
        Status: request.status,
      })),
    );

    assert.deepEqual(
      httpErrors.map((request) => ({
        method: request.method,
        url: request.url,
        status: request.status,
      })),
      [],
      "Ditemukan HTTP response dengan status 4xx atau 5xx",
    );
  });

  // ==================================================
  // NET-004: FAILED NETWORK REQUEST
  // ==================================================

  it("tidak menemukan failed request pada halaman utama", async function () {
    const requests = await captureHomepageRequests();

    const failedRequests = getFailedRequests(requests);

    console.table(
      failedRequests.map((request) => ({
        Method: request.method,
        URL: request.url,
        Error: request.errorText,
        Canceled: request.canceled,
      })),
    );

    assert.deepEqual(
      failedRequests.map((request) => ({
        method: request.method,
        url: request.url,
        error: request.errorText,
      })),
      [],
      "Ditemukan network request yang gagal",
    );
  });

  // ==================================================
  // NETWORK SUMMARY
  // ==================================================

  it("menampilkan ringkasan aktivitas jaringan halaman utama", async function () {
    const requests = await captureHomepageRequests();

    const summary = getNetworkSummary(requests);

    console.log("\n=== HOMEPAGE NETWORK SUMMARY ===");
    console.table(summary.requestsByType);
    console.log(summary);

    assert.ok(summary.totalRequests > 0, "Tidak ada aktivitas jaringan yang tercatat");
  });
});

const assert = require("node:assert/strict");

const { afterEach, beforeEach, describe, it } = require("mocha");

const config = require("../../config/config");
const createDriver = require("../../config/driver");

const {
  getNetworkEvents,
  buildNetworkRequests,
  filterRequestsByOrigin,
  getHttpErrorRequests,
  getFailedRequests,
  getCanceledRequests,
  getIncompleteRequests,
} = require("../../utils/networkHelper");

const TEST_TIMEOUT_MS = 90000;
const RUN_COUNT = 5;

const CAPTURE_OPTIONS = {
  quietMs: 400,
  maxWaitMs: 8000,
  pollIntervalMs: 100,
};

let driver;

// ==================================================
// NETWORK COLLECTION
// ==================================================

async function drainNetworkEvents() {
  await getNetworkEvents(driver);
}

async function collectNetworkRequests() {
  const events = [];
  const pending = new Set();

  const startedAt = Date.now();
  let lastEventAt = startedAt;

  while (Date.now() - startedAt < CAPTURE_OPTIONS.maxWaitMs) {
    const batch = await getNetworkEvents(driver);

    if (batch.length > 0) {
      events.push(...batch);
      lastEventAt = Date.now();

      for (const event of batch) {
        const requestId = event.params?.requestId;

        if (!requestId) continue;

        if (event.method === "Network.requestWillBeSent") {
          pending.add(requestId);
        } else if (
          event.method === "Network.loadingFinished" ||
          event.method === "Network.loadingFailed"
        ) {
          pending.delete(requestId);
        }
      }
    }

    if (Date.now() - lastEventAt >= CAPTURE_OPTIONS.quietMs && pending.size === 0) {
      break;
    }

    await driver.sleep(CAPTURE_OPTIONS.pollIntervalMs);
  }

  return {
    requests: buildNetworkRequests(events),
    pendingRequestCount: pending.size,
  };
}

// ==================================================
// GENERAL UTILITIES
// ==================================================

function getStatusCode(request) {
  const value = request.networkStatusCode ?? request.status;

  const status = Number(value);

  return Number.isFinite(status) ? status : null;
}

function createRunUrl(runNumber) {
  const url = new URL(config.baseUrl);

  url.searchParams.set("net010_run", `${Date.now()}-${runNumber}`);

  return url.href;
}

// ==================================================
// NET-010 TEST SUITE
// ==================================================

describe("NET-010 - Network Reliability Testing", function () {
  this.timeout(TEST_TIMEOUT_MS);

  beforeEach(async function () {
    driver = await createDriver({
      captureNetwork: true,
    });
  });

  afterEach(async function () {
    if (!driver) return;

    try {
      await driver.quit();
    } finally {
      driver = null;
    }
  });

  it(`NET-010 menguji ${RUN_COUNT} navigasi halaman secara berulang`, async function () {
    const runResults = [];
    const allRequests = [];

    for (let runNumber = 1; runNumber <= RUN_COUNT; runNumber++) {
      await drainNetworkEvents();

      const targetUrl = createRunUrl(runNumber);

      const startedAt = Date.now();

      await driver.get(targetUrl);

      await driver.wait(
        () => driver.executeScript(() => document.readyState === "complete"),
        config.timeouts.explicit,
        `Navigasi gagal pada iterasi ${runNumber}`,
      );

      const navigationElapsedMs = Date.now() - startedAt;

      const capture = await collectNetworkRequests();

      const sameOriginRequests = filterRequestsByOrigin(capture.requests, config.baseUrl);

      const documentRequest = sameOriginRequests.find(
        (request) =>
          request.type === "Document" &&
          (request.initialUrl === targetUrl || request.url === targetUrl),
      );

      const status = documentRequest ? getStatusCode(documentRequest) : null;

      const successful =
        status >= 200 &&
        status <= 299 &&
        documentRequest.finished === true &&
        documentRequest.failed !== true;

      runResults.push({
        Run: runNumber,
        Status: status ?? "Unknown",
        Result: successful ? "PASS" : "FAIL",
        NavigationMs: navigationElapsedMs,
        Requests: sameOriginRequests.length,
        Pending: capture.pendingRequestCount,
      });

      allRequests.push(...sameOriginRequests);
    }

    // Analyze all requests from five runs.
    const httpErrors = getHttpErrorRequests(allRequests);

    const failedRequests = getFailedRequests(allRequests);

    const canceledRequests = getCanceledRequests(allRequests);

    const incompleteRequests = getIncompleteRequests(allRequests);

    const successfulRuns = runResults.filter((run) => run.Result === "PASS").length;

    const averageNavigationMs =
      runResults.reduce((sum, run) => sum + run.NavigationMs, 0) / RUN_COUNT;

    console.log("\n=== NET-010 RELIABILITY RUNS ===");

    console.table(runResults);

    console.log("\n=== NET-010 NETWORK SUMMARY ===");

    console.table({
      NavigationRuns: RUN_COUNT,
      SuccessfulNavigations: successfulRuns,
      FailedNavigations: RUN_COUNT - successfulRuns,
      TotalSameOriginRequests: allRequests.length,
      HttpErrors: httpErrors.length,
      FailedRequests: failedRequests.length,
      CanceledRequests: canceledRequests.length,
      IncompleteRequests: incompleteRequests.length,
      AverageNavigationMs: Number(averageNavigationMs.toFixed(2)),
    });

    // Assertions.
    assert.equal(
      successfulRuns,
      RUN_COUNT,
      "Tidak semua navigasi berhasil mendapatkan respons 2xx",
    );

    assert.equal(httpErrors.length, 0, "Ditemukan HTTP error pada request same-origin");

    assert.equal(
      failedRequests.length,
      0,
      "Ditemukan failed request pada request same-origin",
    );

    assert.equal(
      incompleteRequests.length,
      0,
      "Ditemukan incomplete request pada request same-origin",
    );

    console.log("NET-010: PASS");
  });
});

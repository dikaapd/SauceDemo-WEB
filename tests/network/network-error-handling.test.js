const assert = require("node:assert/strict");
const { describe, it, beforeEach, afterEach } = require("mocha");
const { until } = require("selenium-webdriver");

const config = require("../../config/config");
const createDriver = require("../../config/driver");
const LoginPage = require("../../pages/LoginPage");

const { getNetworkEvents, buildNetworkRequests } = require("../../utils/networkHelper");

// ==================================================
// CONFIGURATION
// ==================================================

const TEST_TIMEOUT = 60000;

const CAPTURE_OPTIONS = {
  quietMs: 500,
  maxWaitMs: 8000,
  pollIntervalMs: 100,
};

const HTTP_ERROR_RANGE = {
  min: 400,
  max: 599,
};

// ==================================================
// GENERAL UTILITIES
// ==================================================

function getStatusCode(request) {
  const candidates = [request.networkStatusCode, request.status];

  for (const value of candidates) {
    if (
      value !== null &&
      value !== undefined &&
      value !== "" &&
      Number.isFinite(Number(value))
    ) {
      return Number(value);
    }
  }

  return null;
}

function isHttpError(request) {
  const status = getStatusCode(request);

  return (
    status !== null && status >= HTTP_ERROR_RANGE.min && status <= HTTP_ERROR_RANGE.max
  );
}

function matchesRequestUrl(request, targetUrl) {
  const urls = [request.url, request.initialUrl];

  for (const redirect of request.redirects || []) {
    urls.push(redirect.url, redirect.fromUrl, redirect.toUrl);
  }

  return urls.includes(targetUrl);
}

// ==================================================
// BROWSER SETUP
// ==================================================

async function openLoginPage(driver) {
  const loginPage = new LoginPage(driver);

  await loginPage.open();

  await driver.wait(
    until.elementLocated(loginPage.loginButton),
    config.timeouts.explicit,
    "NET-008: Login page gagal dimuat",
  );

  await driver.wait(
    () => driver.executeScript(() => document.readyState === "complete"),
    config.timeouts.explicit,
    "NET-008: Dokumen belum selesai dimuat",
  );

  return loginPage;
}

// ==================================================
// NETWORK EVENT COLLECTION
// ==================================================

async function clearNetworkEvents(driver) {
  await getNetworkEvents(driver);
}

function updatePendingRequests(events, pendingRequests) {
  for (const event of events) {
    const requestId = event.params?.requestId;

    if (!requestId) {
      continue;
    }

    if (event.method === "Network.requestWillBeSent") {
      pendingRequests.add(requestId);
    }

    if (
      event.method === "Network.loadingFinished" ||
      event.method === "Network.loadingFailed"
    ) {
      pendingRequests.delete(requestId);
    }
  }
}

async function collectNetworkEventsUntilQuiet(driver, options = {}) {
  const settings = {
    ...CAPTURE_OPTIONS,
    ...options,
  };

  const events = [];
  const pendingRequests = new Set();

  const startedAt = Date.now();
  let lastEventAt = startedAt;

  while (Date.now() - startedAt < settings.maxWaitMs) {
    const newEvents = await getNetworkEvents(driver);

    if (newEvents.length > 0) {
      events.push(...newEvents);

      updatePendingRequests(newEvents, pendingRequests);

      lastEventAt = Date.now();
    }

    const isQuiet = Date.now() - lastEventAt >= settings.quietMs;

    if (isQuiet && pendingRequests.size === 0) {
      break;
    }

    await driver.sleep(settings.pollIntervalMs);
  }

  return {
    events,
    pendingRequestCount: pendingRequests.size,
    collectionDurationMs: Date.now() - startedAt,
  };
}

// ==================================================
// CONTROLLED NETWORK REQUEST
// ==================================================

async function executeFetchProbe(driver, targetUrl, mode = "same-origin") {
  return driver.executeAsyncScript(
    function (url, requestMode, callback) {
      fetch(url, {
        method: "GET",
        mode: requestMode,
        cache: "no-store",
      })
        .then(async (response) => {
          const body = await response.text().catch(() => "");

          callback({
            rejected: false,
            ok: response.ok,
            status: response.status,
            statusText: response.statusText,
            responseType: response.type,
            url: response.url,
            bodyPreview: body.slice(0, 120),
          });
        })
        .catch((error) => {
          callback({
            rejected: true,
            errorName: error.name,
            errorMessage: error.message,
          });
        });
    },
    targetUrl,
    mode,
  );
}

// ==================================================
// REQUEST ANALYSIS
// ==================================================

function analyzeNetworkErrors(requests) {
  const httpErrors = requests.filter((request) => isHttpError(request));

  const failedRequests = requests.filter(
    (request) => request.failed === true && request.canceled !== true,
  );

  const canceledRequests = requests.filter((request) => request.canceled === true);

  const incompleteRequests = requests.filter(
    (request) =>
      request.failed !== true &&
      request.canceled !== true &&
      (getStatusCode(request) === null || request.finished !== true),
  );

  const successfulRequests = requests.filter((request) => {
    const status = getStatusCode(request);

    return status !== null && status >= 200 && status <= 299 && request.finished === true;
  });

  return {
    httpErrors,
    failedRequests,
    canceledRequests,
    incompleteRequests,
    successfulRequests,
  };
}

// ==================================================
// REQUEST REPORTING
// ==================================================

function formatRequest(request) {
  return {
    Method: request.method || "-",
    URL: request.url || "-",
    Type: request.type || "Other",
    Status: getStatusCode(request) ?? "Unknown",
    StatusText: request.statusText || "-",
    Finished: request.finished === true,
    Failed: request.failed === true,
    Canceled: request.canceled === true,
    Error: request.errorText || "-",
    BlockedReason: request.blockedReason || "-",
    CORS: request.corsErrorStatus ? JSON.stringify(request.corsErrorStatus) : "-",
  };
}

function displayRequestDetails(title, requests) {
  console.log(`\n=== ${title} ===`);

  if (requests.length === 0) {
    console.log("No matching requests observed.");
    return;
  }

  console.table(requests.map(formatRequest));
}

function displayNetworkReport(
  testId,
  targetUrl,
  browserResult,
  request,
  analysis,
  captureInfo,
) {
  console.log("\n==============================================");
  console.log(`${testId}: NETWORK ERROR HANDLING REPORT`);
  console.log("==============================================");

  console.log("\n=== BROWSER FETCH RESULT ===");

  console.table({
    TargetURL: targetUrl,
    Rejected: browserResult.rejected,
    HTTPStatus: browserResult.status ?? "N/A",
    StatusText: browserResult.statusText || "N/A",
    ErrorName: browserResult.errorName || "N/A",
    ErrorMessage: browserResult.errorMessage || "N/A",
  });

  displayRequestDetails("CAPTURED REQUEST", request ? [request] : []);

  displayRequestDetails("HTTP ERROR RESPONSES", analysis.httpErrors);

  displayRequestDetails("FAILED REQUESTS", analysis.failedRequests);

  displayRequestDetails("CANCELED REQUESTS", analysis.canceledRequests);

  displayRequestDetails("INCOMPLETE REQUESTS", analysis.incompleteRequests);

  console.log("\n=== NETWORK ERROR SUMMARY ===");

  console.table({
    TotalCapturedRequests: request ? 1 : 0,
    SuccessfulRequests: analysis.successfulRequests.length,
    HttpErrors: analysis.httpErrors.length,
    FailedRequests: analysis.failedRequests.length,
    CanceledRequests: analysis.canceledRequests.length,
    IncompleteRequests: analysis.incompleteRequests.length,
    PendingAtCaptureEnd: captureInfo.pendingRequestCount,
    CollectionDurationMs: captureInfo.collectionDurationMs,
  });

  console.log("==============================================\n");
}

// ==================================================
// ERROR ASSERTIONS
// ==================================================

function assertHttpErrorDetected(request, browserResult, testId) {
  assert.ok(request, `${testId}: Target request tidak ditemukan`);

  assert.ok(
    browserResult.status >= HTTP_ERROR_RANGE.min &&
      browserResult.status <= HTTP_ERROR_RANGE.max,
    `${testId}: Browser tidak menerima HTTP error response`,
  );

  assert.ok(
    isHttpError(request),
    `${testId}: Network Helper tidak mengidentifikasi HTTP error`,
  );

  assert.equal(
    request.finished,
    true,
    `${testId}: HTTP error response seharusnya selesai diterima`,
  );

  assert.equal(
    request.failed,
    false,
    `${testId}: HTTP error response tidak boleh diklasifikasikan sebagai transport failure`,
  );
}

function assertNetworkFailureDetected(request, browserResult, testId) {
  assert.ok(request, `${testId}: Failed request tidak ditemukan`);

  const networkFailure = request.failed === true && request.canceled !== true;

  const httpError = isHttpError(request);

  assert.ok(
    networkFailure || httpError,
    `${testId}: Tidak ditemukan network failure atau HTTP error`,
  );

  assert.ok(
    browserResult.rejected || httpError,
    `${testId}: Browser tidak melaporkan kegagalan request`,
  );

  if (networkFailure) {
    assert.ok(
      request.errorText || request.blockedReason,
      `${testId}: Detail penyebab network failure tidak tersedia`,
    );
  }
}

// ==================================================
// NET-008 TEST SUITE
// ==================================================

describe("NET-008 - Network Error Handling", function () {
  this.timeout(TEST_TIMEOUT);

  let driver;

  beforeEach(async function () {
    driver = await createDriver({
      captureNetwork: true,
    });
  });

  afterEach(async function () {
    if (!driver) {
      return;
    }

    try {
      await driver.quit();
    } catch (error) {
      console.warn("Browser cleanup warning:", error.message);
    } finally {
      driver = null;
    }
  });

  // ==============================================
  // NET-008A: HTTP 404 ERROR DETECTION
  // ==============================================

  it("NET-008A mendeteksi HTTP 404 pada missing resource", async function () {
    await openLoginPage(driver);

    // Clear page-load requests before the probe.
    await clearNetworkEvents(driver);

    const targetUrl = new URL(
      `/assets/__net008_missing_resource_${Date.now()}.js`,
      config.baseUrl,
    ).href;

    // Generate a controlled same-origin 404 request.
    const browserResult = await executeFetchProbe(driver, targetUrl, "same-origin");

    const captureInfo = await collectNetworkEventsUntilQuiet(driver);

    const requests = buildNetworkRequests(captureInfo.events);

    const request = requests.find((item) => matchesRequestUrl(item, targetUrl));

    const analysis = analyzeNetworkErrors(request ? [request] : []);

    displayNetworkReport(
      "NET-008A",
      targetUrl,
      browserResult,
      request,
      analysis,
      captureInfo,
    );

    assert.equal(
      browserResult.status,
      404,
      "NET-008A: Missing asset seharusnya menghasilkan HTTP 404",
    );

    assertHttpErrorDetected(request, browserResult, "NET-008A");

    console.log("\nNET-008A: PASS");
  });

  // ==============================================
  // NET-008B: NETWORK CONNECTION FAILURE
  // ==============================================

  it("NET-008B mendeteksi network connection failure", async function () {
    await openLoginPage(driver);

    // Clear page-load requests before the probe.
    await clearNetworkEvents(driver);

    // Port 65534 is used as a controlled
    // unreachable local HTTPS endpoint.
    const targetUrl =
      `https://127.0.0.1:65534/` + `net008-connection-failure-${Date.now()}`;

    const browserResult = await executeFetchProbe(driver, targetUrl, "no-cors");

    const captureInfo = await collectNetworkEventsUntilQuiet(driver);

    const requests = buildNetworkRequests(captureInfo.events);

    const request = requests.find((item) => matchesRequestUrl(item, targetUrl));

    const analysis = analyzeNetworkErrors(request ? [request] : []);

    displayNetworkReport(
      "NET-008B",
      targetUrl,
      browserResult,
      request,
      analysis,
      captureInfo,
    );

    assertNetworkFailureDetected(request, browserResult, "NET-008B");

    console.log("\nNET-008B: PASS");
  });
});

const { describe, it, beforeEach, afterEach } = require("mocha");
const assert = require("node:assert/strict");
const { until } = require("selenium-webdriver");

const config = require("../../config/config");
const createDriver = require("../../config/driver");

const LoginPage = require("../../pages/LoginPage");
const InventoryPage = require("../../pages/InventoryPage");
const CartPage = require("../../pages/CartPage");
const CheckoutPage = require("../../pages/CheckoutPage");

const {
  getNetworkEvents,
  buildNetworkRequests,
  filterRequestsByOrigin,
} = require("../../utils/networkHelper");

// =============================================================================
// 1. CONFIGURATION
// =============================================================================

const TIMEOUT = config.timeouts.explicit;

const PRODUCT_NAME = "Sauce Labs Backpack";
const EXPECTED_PRODUCT_COUNT = 6;

const APP_SHELL_PATH = "/";
const INVENTORY_PATH = "/inventory.html";
const CHECKOUT_INFORMATION_PATH = "/checkout-step-one.html";
const CHECKOUT_OVERVIEW_PATH = "/checkout-step-two.html";
const CHECKOUT_COMPLETE_PATH = "/checkout-complete.html";

const ORDER_CONFIRMATION_TEXT = "Thank you for your order!";

const NETWORK_OPTIONS = Object.freeze({
  quietMs: 500,
  maxWaitMs: 5000,
  pollIntervalMs: 100,
});

const API_RESOURCE_TYPES = new Set(["XHR", "Fetch", "Preflight"]);

const STATIC_RESOURCE_TYPES = new Set([
  "Script",
  "Stylesheet",
  "Image",
  "Font",
  "Media",
  "Manifest",
]);

// =============================================================================
// 2. GENERAL UTILITIES
// =============================================================================

function normalizeError(error) {
  return error instanceof Error ? error : new Error(String(error));
}

function getStatusCode(request) {
  const value = request?.status;

  if (value === null || value === undefined || value === "") {
    return null;
  }

  const status = Number(value);

  return Number.isFinite(status) ? status : null;
}

function getDurationMs(request) {
  const value = request?.durationMs;

  if (value === null || value === undefined || value === "") {
    return null;
  }

  const duration = Number(value);

  return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function normalizePathname(pathname) {
  const normalized = String(pathname || "/").replace(/\/+$/, "");

  return normalized || "/";
}

function isExpectedPage(currentUrl, expectedPath, baseUrl = config.baseUrl) {
  try {
    const actualUrl = new URL(currentUrl);
    const expectedOrigin = new URL(baseUrl).origin;

    return (
      actualUrl.origin === expectedOrigin &&
      normalizePathname(actualUrl.pathname) === normalizePathname(expectedPath)
    );
  } catch {
    return false;
  }
}

async function waitForPage(driver, expectedPath, message) {
  await driver.wait(
    async () => {
      const currentUrl = await driver.getCurrentUrl();

      return isExpectedPage(currentUrl, expectedPath);
    },
    TIMEOUT,
    message,
  );
}

function createCheck(name, passed, detail = "") {
  return {
    name,
    passed: Boolean(passed),
    detail,
  };
}

function assertChecks(checks, testId, sectionName) {
  const failedChecks = checks
    .filter((check) => !check.passed)
    .map((check) => (check.detail ? `${check.name} (${check.detail})` : check.name));

  assert.deepEqual(failedChecks, [], `${testId}: ${sectionName} validation failed`);
}

// =============================================================================
// 3. NETWORK CLASSIFICATION
// =============================================================================

function classifyRequest(request) {
  const type = request?.type || "Other";

  if (API_RESOURCE_TYPES.has(type)) {
    return "API";
  }

  if (type === "Document") {
    return "DOCUMENT";
  }

  if (STATIC_RESOURCE_TYPES.has(type)) {
    return "STATIC_RESOURCE";
  }

  return "OTHER_RESOURCE";
}

// =============================================================================
// 4. NETWORK ANALYSIS
// =============================================================================

function analyzeNetworkRequests(requests) {
  const analysis = {
    apiRequests: [],
    documentRequests: [],
    staticResourceRequests: [],
    otherRequests: [],

    httpErrors: [],
    failedRequests: [],
    canceledRequests: [],
    incompleteRequests: [],

    successfulResponses: [],
    redirectResponses: [],
    redirectedRequests: [],
  };

  for (const request of requests) {
    const status = getStatusCode(request);

    const category = classifyRequest(request);

    // Resource classification

    switch (category) {
      case "API":
        analysis.apiRequests.push(request);
        break;

      case "DOCUMENT":
        analysis.documentRequests.push(request);
        break;

      case "STATIC_RESOURCE":
        analysis.staticResourceRequests.push(request);
        break;

      default:
        analysis.otherRequests.push(request);
    }

    // HTTP errors

    if (status !== null && status >= 400 && status < 600) {
      analysis.httpErrors.push(request);
    }

    // Request lifecycle classification

    if (request.canceled === true) {
      analysis.canceledRequests.push(request);
    } else if (request.failed === true) {
      analysis.failedRequests.push(request);
    } else if (status === null || request.finished !== true) {
      analysis.incompleteRequests.push(request);
    }

    // Successful final responses

    if (status !== null && status >= 200 && status < 300) {
      analysis.successfulResponses.push(request);
    }

    // Redirect responses, including intermediate redirect hops

    const redirects = Array.isArray(request.redirects) ? request.redirects : [];

    for (const redirect of redirects) {
      const redirectStatus = getStatusCode(redirect);

      if (redirectStatus !== null && redirectStatus >= 300 && redirectStatus < 400) {
        analysis.redirectResponses.push({
          ...request,
          url: redirect.url || request.url,
          status: redirectStatus,
          redirectHop: true,
        });
      }
    }

    // Final response may also be a redirect

    if (status !== null && status >= 300 && status < 400) {
      analysis.redirectResponses.push(request);
    }

    if (redirects.length > 0) {
      analysis.redirectedRequests.push(request);
    }
  }

  return analysis;
}

// =============================================================================
// 5. RESPONSE TIME ANALYSIS
// =============================================================================

function getResponseTimeStats(requests) {
  const durations = requests
    .map(getDurationMs)
    .filter((duration) => duration !== null)
    .sort((a, b) => a - b);

  if (durations.length === 0) {
    return {
      count: 0,
      minMs: null,
      maxMs: null,
      averageMs: null,
      medianMs: null,
    };
  }

  const middleIndex = Math.floor(durations.length / 2);

  const median =
    durations.length % 2 === 0
      ? (durations[middleIndex - 1] + durations[middleIndex]) / 2
      : durations[middleIndex];

  const average =
    durations.reduce((total, duration) => total + duration, 0) / durations.length;

  return {
    count: durations.length,
    minMs: Number(durations[0].toFixed(2)),
    maxMs: Number(durations[durations.length - 1].toFixed(2)),
    averageMs: Number(average.toFixed(2)),
    medianMs: Number(median.toFixed(2)),
  };
}

// =============================================================================
// 6. NETWORK EVENT COLLECTION
// =============================================================================

function resolveNetworkOptions(options = {}) {
  const resolved = {
    ...NETWORK_OPTIONS,
    ...options,
  };

  if (!Number.isFinite(resolved.quietMs) || resolved.quietMs < 0) {
    throw new TypeError("quietMs must be a non-negative number.");
  }

  if (!Number.isFinite(resolved.maxWaitMs) || resolved.maxWaitMs <= 0) {
    throw new TypeError("maxWaitMs must be greater than zero.");
  }

  if (!Number.isFinite(resolved.pollIntervalMs) || resolved.pollIntervalMs <= 0) {
    throw new TypeError("pollIntervalMs must be greater than zero.");
  }

  return resolved;
}

function updatePendingRequestIds(pendingRequestIds, events) {
  for (const event of events) {
    const requestId = event.params?.requestId;

    if (!requestId) {
      continue;
    }

    if (event.method === "Network.requestWillBeSent") {
      pendingRequestIds.add(requestId);
    } else if (
      event.method === "Network.loadingFinished" ||
      event.method === "Network.loadingFailed"
    ) {
      pendingRequestIds.delete(requestId);
    }
  }
}

async function discardPreviousNetworkEvents(driver) {
  const events = await getNetworkEvents(driver);

  if (!Array.isArray(events)) {
    throw new TypeError("getNetworkEvents() must return an array.");
  }

  return events.length;
}

async function collectNetworkEventsUntilQuiet(driver, options = {}) {
  const { quietMs, maxWaitMs, pollIntervalMs } = resolveNetworkOptions(options);

  const events = [];
  const pendingRequestIds = new Set();

  const startedAt = Date.now();

  let lastEventAt = startedAt;
  let completed = false;
  let collectionError = null;

  while (Date.now() - startedAt < maxWaitMs) {
    let newEvents;

    try {
      newEvents = await getNetworkEvents(driver);

      if (!Array.isArray(newEvents)) {
        throw new TypeError("getNetworkEvents() must return an array.");
      }
    } catch (error) {
      collectionError = normalizeError(error);
      break;
    }

    if (newEvents.length > 0) {
      events.push(...newEvents);

      lastEventAt = Date.now();

      updatePendingRequestIds(pendingRequestIds, newEvents);
    }

    const quietPeriodElapsed = Date.now() - lastEventAt >= quietMs;

    if (quietPeriodElapsed && pendingRequestIds.size === 0) {
      completed = true;
      break;
    }

    const remainingMs = maxWaitMs - (Date.now() - startedAt);

    if (remainingMs <= 0) {
      break;
    }

    try {
      await driver.sleep(Math.min(pollIntervalMs, remainingMs));
    } catch (error) {
      collectionError = normalizeError(error);
      break;
    }
  }

  return {
    events,
    completed,
    timedOut: !completed && collectionError === null,
    collectionError,
    pendingRequestIds: [...pendingRequestIds],
    elapsedMs: Date.now() - startedAt,
  };
}

// =============================================================================
// 7. NETWORK PHASE CAPTURE
// =============================================================================

function createPhaseReport(name, actionDurationMs, collection) {
  let requests = [];
  let analysis = analyzeNetworkRequests(requests);
  let analysisError = null;

  try {
    const allRequests = buildNetworkRequests(collection.events);

    requests = filterRequestsByOrigin(allRequests, config.baseUrl);

    analysis = analyzeNetworkRequests(requests);
  } catch (error) {
    analysisError = normalizeError(error);
  }

  return {
    name,
    actionDurationMs,
    requests,
    analysis,
    collection,

    drainError: null,
    actionError: null,
    analysisError,
  };
}

async function captureNetworkPhase(driver, phaseName, action) {
  let drainError = null;

  try {
    await discardPreviousNetworkEvents(driver);
  } catch (error) {
    drainError = normalizeError(error);
  }

  const startedAt = Date.now();

  let actionError = null;

  try {
    await action();
  } catch (error) {
    actionError = normalizeError(error);
  }

  const actionDurationMs = Date.now() - startedAt;

  const collection = await collectNetworkEventsUntilQuiet(driver);

  const phase = createPhaseReport(phaseName, actionDurationMs, collection);

  phase.drainError = drainError;
  phase.actionError = actionError;

  return phase;
}

function getPhaseExecutionErrors(phase) {
  const errors = [
    {
      label: "clearing previous network events",
      error: phase.drainError,
    },
    {
      label: "UI action",
      error: phase.actionError,
    },
    {
      label: "collecting network events",
      error: phase.collection.collectionError,
    },
    {
      label: "building network report",
      error: phase.analysisError,
    },
  ].filter(({ error }) => error);

  if (phase.collection.timedOut) {
    const pendingDescription =
      phase.collection.pendingRequestIds.length > 0
        ? ` Pending request IDs: ${phase.collection.pendingRequestIds.join(", ")}.`
        : "";

    errors.push({
      label: "network event collection timeout",
      error: new Error(
        `Collection exceeded ${phase.collection.elapsedMs} ms.${pendingDescription}`,
      ),
    });
  }

  return errors;
}

function assertPhaseExecutionSucceeded(phase, testId) {
  const errors = getPhaseExecutionErrors(phase);

  if (errors.length === 0) {
    return;
  }

  const details = errors
    .map(({ label, error }) => `${label}: ${error.message || String(error)}`)
    .join("; ");

  const failure = new Error(`${testId}: ${phase.name} failed (${details}).`);

  failure.cause = errors[0].error;
  failure.networkPhaseReport = phase;

  throw failure;
}

async function captureRequiredPhase(driver, phaseName, action, phaseReports, testId) {
  const phase = await captureNetworkPhase(driver, phaseName, action);

  phaseReports.push(phase);

  if (getPhaseExecutionErrors(phase).length > 0) {
    const requests = phaseReports.flatMap((report) => report.requests);

    const analysis = analyzeNetworkRequests(requests);

    const networkChecks = createNetworkHealthChecks(analysis, phaseReports);

    displayNetworkReport(testId, phaseReports, requests, analysis, [], networkChecks);

    displayFailedPhase(phase, testId);

    assertPhaseExecutionSucceeded(phase, testId);
  }

  return phase;
}

// =============================================================================
// 8. PAGE HELPERS
// =============================================================================

async function waitForInventoryImages(driver) {
  await driver.wait(
    () =>
      driver.executeScript((expectedCount) => {
        const images = Array.from(document.querySelectorAll(".inventory_item_img img"));

        return (
          document.readyState === "complete" &&
          images.length === expectedCount &&
          images.every((image) => image.complete && image.naturalWidth > 0)
        );
      }, EXPECTED_PRODUCT_COUNT),
    TIMEOUT,
    "Inventory atau gambar produk belum selesai dimuat",
  );
}

async function startInventorySession(driver) {
  const loginPage = new LoginPage(driver);
  const inventoryPage = new InventoryPage(driver);

  await loginPage.open();

  await driver.wait(
    until.elementLocated(loginPage.loginButton),
    TIMEOUT,
    "Login page tidak berhasil dimuat",
  );

  await loginPage.login(config.credentials.username, config.credentials.password);

  await waitForPage(driver, INVENTORY_PATH, "Login gagal membuka halaman inventory");

  await inventoryPage.waitUntilLoaded();

  await waitForInventoryImages(driver);

  return inventoryPage;
}

async function waitForProductAdded(driver, inventoryPage) {
  await driver.wait(
    async () => (await inventoryPage.getProductButtonText(PRODUCT_NAME)) === "Remove",
    TIMEOUT,
    "Tombol produk tidak berubah menjadi Remove",
  );

  await driver.wait(
    async () => (await inventoryPage.getCartBadgeCount()) === 1,
    TIMEOUT,
    "Cart badge tidak menunjukkan satu produk",
  );
}

function containsOnlyProduct(productNames, expectedProductName) {
  return (
    Array.isArray(productNames) &&
    productNames.length === 1 &&
    productNames[0] === expectedProductName
  );
}

// =============================================================================
// 9. NETWORK HEALTH VALIDATION
// =============================================================================

function createNetworkHealthChecks(analysis, phaseReports) {
  const collectionCompleted = phaseReports.every(
    (phase) =>
      phase.collection.completed &&
      !phase.collection.collectionError &&
      !phase.collection.timedOut &&
      !phase.drainError &&
      !phase.analysisError,
  );

  return [
    createCheck(
      "Network event collection completed",
      collectionCompleted,
      collectionCompleted
        ? ""
        : "One or more phases timed out or could not collect events",
    ),

    createCheck(
      "No HTTP 4xx/5xx responses",
      analysis.httpErrors.length === 0,
      `${analysis.httpErrors.length} HTTP error(s) detected`,
    ),

    createCheck(
      "No failed network requests",
      analysis.failedRequests.length === 0,
      `${analysis.failedRequests.length} failed request(s) detected`,
    ),

    createCheck(
      "No incomplete network requests",
      analysis.incompleteRequests.length === 0,
      `${analysis.incompleteRequests.length} incomplete request(s) detected`,
    ),
  ];
}

function assertNetworkHealth(analysis, testId, phaseReports) {
  const checks = createNetworkHealthChecks(analysis, phaseReports);

  assertChecks(checks, testId, "Network");

  if (analysis.canceledRequests.length > 0) {
    console.warn(
      `${testId}: ${analysis.canceledRequests.length} canceled request(s) require review.`,
    );
  }

  if (analysis.apiRequests.length === 0) {
    console.log(`${testId}: No XHR/Fetch request observed.`);
  }
}

// =============================================================================
// 10. NETWORK REPORTING
// =============================================================================

function getNetworkStatus(requests, analysis, phaseReports) {
  const collectionIncomplete = phaseReports.some(
    (phase) =>
      !phase.collection.completed ||
      phase.collection.collectionError ||
      phase.collection.timedOut ||
      phase.drainError ||
      phase.analysisError,
  );

  if (requests.length === 0) {
    return {
      observation: "NO_REQUESTS_OBSERVED",
      health: collectionIncomplete ? "COLLECTION_INCOMPLETE" : "NOT_APPLICABLE",
      api: "NOT_OBSERVED",
    };
  }

  const hasNetworkIssues =
    analysis.httpErrors.length > 0 ||
    analysis.failedRequests.length > 0 ||
    analysis.incompleteRequests.length > 0;

  let health = "NO_ERRORS_OBSERVED";

  if (hasNetworkIssues) {
    health = "ISSUES_FOUND";
  } else if (collectionIncomplete) {
    health = "COLLECTION_INCOMPLETE";
  } else if (analysis.canceledRequests.length > 0) {
    health = "REVIEW_CANCELED_REQUESTS";
  }

  return {
    observation: "REQUESTS_OBSERVED",
    health,
    api:
      analysis.apiRequests.length > 0 ? "API_REQUESTS_OBSERVED" : "NO_XHR_FETCH_OBSERVED",
  };
}

function formatRequest(request) {
  return {
    Method: request.method || "-",
    URL: request.url || "-",
    Type: request.type || "Other",
    Category: classifyRequest(request),
    Status: getStatusCode(request) ?? "Unknown",
    Finished: request.finished ?? false,
    Failed: request.failed ?? false,
    Canceled: request.canceled ?? false,
    Redirects: request.redirects?.length || 0,
    DurationMs: getDurationMs(request) ?? "N/A",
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

function formatDurationStats(stats) {
  return {
    Samples: stats.count,
    MinMs: stats.minMs ?? "N/A",
    AverageMs: stats.averageMs ?? "N/A",
    MedianMs: stats.medianMs ?? "N/A",
    MaxMs: stats.maxMs ?? "N/A",
  };
}

function displayNetworkReport(
  testId,
  phaseReports,
  requests,
  analysis,
  uiChecks,
  networkChecks = createNetworkHealthChecks(analysis, phaseReports),
) {
  const networkStatus = getNetworkStatus(requests, analysis, phaseReports);

  const uiPassed = uiChecks.every((check) => check.passed);

  const networkPassed = networkChecks.every((check) => check.passed);

  const phaseExecutionPassed = phaseReports.every(
    (phase) => getPhaseExecutionErrors(phase).length === 0,
  );

  const overallResult =
    uiPassed && networkPassed && phaseExecutionPassed ? "PASS" : "FAIL";

  console.log("\n============================================");
  console.log(`${testId}: NETWORK TEST REPORT`);
  console.log("============================================");

  // UI validation

  console.log("\n=== UI VALIDATION ===");

  console.table(
    uiChecks.map((check) => ({
      Validation: check.name,
      Result: check.passed ? "PASS" : "FAIL",
      Detail: check.detail || "-",
    })),
  );

  // Network validation

  console.log("\n=== NETWORK VALIDATION ===");

  console.table(
    networkChecks.map((check) => ({
      Validation: check.name,
      Result: check.passed ? "PASS" : "FAIL",
      Detail: check.detail || "-",
    })),
  );

  // Phase summary

  console.log("\n=== NETWORK PHASE SUMMARY ===");

  console.table(
    phaseReports.map((phase) => ({
      Phase: phase.name,
      ActionDurationMs: phase.actionDurationMs,

      Action: phase.actionError ? "FAILED" : "PASSED",

      BufferDrain: phase.drainError ? "FAILED" : "PASSED",

      Collection: phase.collection.completed
        ? "COMPLETE"
        : phase.collection.timedOut
          ? "TIMED_OUT"
          : "ERROR",

      CollectionDurationMs: phase.collection.elapsedMs,

      PendingRequests: phase.collection.pendingRequestIds.length,

      TotalRequests: phase.requests.length,
      API: phase.analysis.apiRequests.length,
      StaticResources: phase.analysis.staticResourceRequests.length,
      Documents: phase.analysis.documentRequests.length,
      Other: phase.analysis.otherRequests.length,
      HttpErrors: phase.analysis.httpErrors.length,
      Failed: phase.analysis.failedRequests.length,
      Canceled: phase.analysis.canceledRequests.length,
      Incomplete: phase.analysis.incompleteRequests.length,
    })),
  );

  // Resource classification

  displayRequestDetails("API TRAFFIC - XHR / FETCH", analysis.apiRequests);

  displayRequestDetails("STATIC RESOURCE TRAFFIC", analysis.staticResourceRequests);

  displayRequestDetails("DOCUMENT REQUESTS", analysis.documentRequests);

  displayRequestDetails("OTHER RESOURCE REQUESTS", analysis.otherRequests);

  // Network errors

  displayRequestDetails("HTTP ERROR RESPONSES", analysis.httpErrors);

  displayRequestDetails("FAILED REQUESTS", analysis.failedRequests);

  displayRequestDetails("CANCELED REQUESTS", analysis.canceledRequests);

  displayRequestDetails("INCOMPLETE REQUESTS", analysis.incompleteRequests);

  // Redirect responses

  displayRequestDetails("REDIRECT RESPONSES", analysis.redirectResponses);

  // Response time analysis

  console.log("\n=== RESPONSE TIME ANALYSIS ===");

  console.table([
    {
      RequestGroup: "All Requests",
      ...formatDurationStats(getResponseTimeStats(requests)),
    },
    {
      RequestGroup: "API Requests",
      ...formatDurationStats(getResponseTimeStats(analysis.apiRequests)),
    },
    {
      RequestGroup: "Static Resources",
      ...formatDurationStats(getResponseTimeStats(analysis.staticResourceRequests)),
    },
  ]);

  // Final network summary

  console.log("\n=== FINAL NETWORK SUMMARY ===");

  console.table([
    {
      TotalRequests: requests.length,
      APIRequests: analysis.apiRequests.length,
      StaticResourceRequests: analysis.staticResourceRequests.length,
      DocumentRequests: analysis.documentRequests.length,
      OtherRequests: analysis.otherRequests.length,
      SuccessfulResponses: analysis.successfulResponses.length,
      RedirectResponses: analysis.redirectResponses.length,
      RedirectedRequests: analysis.redirectedRequests.length,
      HttpErrors: analysis.httpErrors.length,
      FailedRequests: analysis.failedRequests.length,
      CanceledRequests: analysis.canceledRequests.length,
      IncompleteRequests: analysis.incompleteRequests.length,
    },
  ]);

  // Final assessment

  console.log("\n=== FINAL ASSESSMENT ===");

  console.table([
    {
      UIValidation: uiPassed ? "PASS" : "FAIL",
      NetworkValidation: networkPassed ? "PASS" : "FAIL",
      PhaseExecution: phaseExecutionPassed ? "PASS" : "FAIL",
      NetworkObservation: networkStatus.observation,
      NetworkHealth: networkStatus.health,
      APIActivity: networkStatus.api,
      OverallResult: overallResult,
    },
  ]);

  if (requests.length === 0) {
    console.log("NETWORK VALIDATION: No same-origin HTTP request was observed.");
  }

  if (analysis.apiRequests.length === 0) {
    console.log("API COVERAGE: No XHR/Fetch request observed during this test scenario.");
  }

  console.log("============================================\n");
}

function displayFailedPhase(phase, testId) {
  const errors = getPhaseExecutionErrors(phase);

  if (errors.length === 0) {
    return;
  }

  console.error(`\n${testId}: ${phase.name} did not complete successfully.`);

  for (const { label, error } of errors) {
    console.error(`- ${label}: ${error.message || String(error)}`);
  }

  console.error(
    `${phase.requests.length} same-origin request(s) were captured for diagnosis.`,
  );

  displayRequestDetails("NETWORK REQUESTS CAPTURED DURING FAILED PHASE", phase.requests);
}

// =============================================================================
// 11. DOCUMENT REQUEST VALIDATION
// =============================================================================

/**
 * Finds a specific application document request.
 *
 * IMPORTANT:
 * config.baseUrl is used only to determine the origin.
 * expectedPath is supplied explicitly.
 *
 * SauceDemo loads its application shell from "/".
 * The "/inventory.html" URL is a client-side application route.
 */
function findMainDocumentRequest(requests, baseUrlValue, expectedPath = APP_SHELL_PATH) {
  const expectedOrigin = new URL(baseUrlValue).origin;

  const normalizedExpectedPath = normalizePathname(expectedPath);

  return requests.find((request) => {
    if (request.type !== "Document" || !request.url) {
      return false;
    }

    const candidateUrls = [request.initialUrl, request.url].filter(Boolean);

    return candidateUrls.some((candidate) => {
      try {
        const requestUrl = new URL(candidate);

        return (
          requestUrl.origin === expectedOrigin &&
          normalizePathname(requestUrl.pathname) === normalizedExpectedPath
        );
      } catch {
        return false;
      }
    });
  });
}

// =============================================================================
// 12. TEST SUITE
// =============================================================================

describe("Network Testing - Inventory, Cart, and Checkout", function () {
  this.timeout(45000);

  let driver;

  beforeEach(async function () {
    config.validateCredentials();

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

  // =========================================================================
  // NET-004: INVENTORY RESOURCE VALIDATION
  // =========================================================================

  it("NET-004 memvalidasi seluruh resource halaman inventory", async function () {
    const phaseReports = [];

    let inventoryPage = null;

    const phase = await captureRequiredPhase(
      driver,
      "Login and Inventory Load",
      async () => {
        inventoryPage = await startInventorySession(driver);
      },
      phaseReports,
      "NET-004",
    );

    const requests = phase.requests;
    const analysis = phase.analysis;

    // Find the original application shell document.
    // Do not use INVENTORY_PATH here.

    const mainDocument = findMainDocumentRequest(
      requests,
      config.baseUrl,
      APP_SHELL_PATH,
    );

    const currentUrl = await driver.getCurrentUrl();

    const productCount = inventoryPage ? await inventoryPage.getProductCount() : 0;

    // UI validation

    const uiChecks = [
      createCheck(
        "Inventory application route opened",
        isExpectedPage(currentUrl, INVENTORY_PATH),
        `Current URL: ${currentUrl}`,
      ),

      createCheck(
        `All ${EXPECTED_PRODUCT_COUNT} products displayed`,
        productCount === EXPECTED_PRODUCT_COUNT,
        `Actual product count: ${productCount}`,
      ),
    ];

    // Network validation

    const documentStatus = getStatusCode(mainDocument || {});

    const networkChecks = [
      ...createNetworkHealthChecks(analysis, phaseReports),

      createCheck(
        "Same-origin requests observed",
        requests.length > 0,
        `${requests.length} request(s) observed`,
      ),

      createCheck(
        "Application shell document request observed",
        Boolean(mainDocument),
        mainDocument?.url || "Application shell document not found",
      ),

      createCheck(
        "Application shell returned HTTP 200",
        documentStatus === 200,
        `Actual status: ${documentStatus ?? "Unknown"}`,
      ),
    ];

    // Report

    displayNetworkReport(
      "NET-004",
      phaseReports,
      requests,
      analysis,
      uiChecks,
      networkChecks,
    );

    // Assertions

    assertChecks(uiChecks, "NET-004", "UI");

    assertChecks(networkChecks, "NET-004", "Network");

    if (analysis.canceledRequests.length > 0) {
      console.warn(
        `NET-004: ${analysis.canceledRequests.length} canceled request(s) require review.`,
      );
    }

    console.log("\nNET-004: PASS");
  });

  // =========================================================================
  // NET-005: ADD-TO-CART NETWORK MONITORING
  // =========================================================================

  it("NET-005 memonitor aktivitas jaringan ketika produk ditambahkan ke cart", async function () {
    const inventoryPage = await startInventorySession(driver);

    const phaseReports = [];

    const phase = await captureRequiredPhase(
      driver,
      "Add Product to Cart",
      async () => {
        await inventoryPage.addProductToCart(PRODUCT_NAME);

        await waitForProductAdded(driver, inventoryPage);
      },
      phaseReports,
      "NET-005",
    );

    const buttonText = await inventoryPage.getProductButtonText(PRODUCT_NAME);

    const cartBadge = await inventoryPage.getCartBadgeCount();

    // UI validation

    const uiChecks = [
      createCheck(
        "Product button changed to Remove",
        buttonText === "Remove",
        `Actual button text: ${buttonText}`,
      ),

      createCheck(
        "Cart badge displays one product",
        cartBadge === 1,
        `Actual cart badge: ${cartBadge}`,
      ),
    ];

    // Network validation

    const networkChecks = createNetworkHealthChecks(phase.analysis, phaseReports);

    // Report

    displayNetworkReport(
      "NET-005",
      phaseReports,
      phase.requests,
      phase.analysis,
      uiChecks,
      networkChecks,
    );

    // Assertions

    assertChecks(uiChecks, "NET-005", "UI");

    assertNetworkHealth(phase.analysis, "NET-005", phaseReports);

    // XHR/Fetch is not mandatory because SauceDemo
    // may update cart state entirely on the client side.

    console.log("\nNET-005: PASS");
  });

  // =========================================================================
  // NET-006: CHECKOUT NETWORK MONITORING
  // =========================================================================

  it("NET-006 memonitor aktivitas jaringan selama proses checkout", async function () {
    config.validateCheckoutInfo();

    const inventoryPage = await startInventorySession(driver);

    const cartPage = new CartPage(driver);

    const checkoutPage = new CheckoutPage(driver);

    // ---------------------------------------------------------------------
    // Prepare cart before measuring checkout phases
    // ---------------------------------------------------------------------

    await inventoryPage.addProductToCart(PRODUCT_NAME);

    await waitForProductAdded(driver, inventoryPage);

    await cartPage.openCart();

    const cartProducts = await cartPage.getProductNames();

    assert.deepEqual(
      cartProducts,
      [PRODUCT_NAME],
      "NET-006: Cart must contain the selected product",
    );

    const phaseReports = [];

    // ---------------------------------------------------------------------
    // PHASE 1: CHECKOUT INFORMATION
    // ---------------------------------------------------------------------

    await captureRequiredPhase(
      driver,
      "Checkout Information",
      async () => {
        await cartPage.clickCheckout();

        await waitForPage(
          driver,
          CHECKOUT_INFORMATION_PATH,
          "Checkout Information failed to open",
        );

        await checkoutPage.waitForInformationPage();
      },
      phaseReports,
      "NET-006",
    );

    const informationOpened = isExpectedPage(
      await driver.getCurrentUrl(),
      CHECKOUT_INFORMATION_PATH,
    );

    // ---------------------------------------------------------------------
    // PHASE 2: CHECKOUT OVERVIEW
    // ---------------------------------------------------------------------

    await captureRequiredPhase(
      driver,
      "Checkout Overview",
      async () => {
        await checkoutPage.fillInformation(
          config.checkoutInfo.firstName,
          config.checkoutInfo.lastName,
          config.checkoutInfo.postalCode,
        );

        await checkoutPage.continue();

        await waitForPage(
          driver,
          CHECKOUT_OVERVIEW_PATH,
          "Checkout Overview failed to open",
        );

        await checkoutPage.waitForOverview();
      },
      phaseReports,
      "NET-006",
    );

    const overviewOpened = isExpectedPage(
      await driver.getCurrentUrl(),
      CHECKOUT_OVERVIEW_PATH,
    );

    const summaryProducts = await checkoutPage.getSummaryProductNames();

    // ---------------------------------------------------------------------
    // PHASE 3: CHECKOUT COMPLETE
    // ---------------------------------------------------------------------

    await captureRequiredPhase(
      driver,
      "Checkout Complete",
      async () => {
        await checkoutPage.finishOrder();

        await waitForPage(
          driver,
          CHECKOUT_COMPLETE_PATH,
          "Checkout Complete failed to open",
        );

        await checkoutPage.waitForComplete();
      },
      phaseReports,
      "NET-006",
    );

    const completeOpened = isExpectedPage(
      await driver.getCurrentUrl(),
      CHECKOUT_COMPLETE_PATH,
    );

    const completeHeader = await checkoutPage.getCompleteHeader();

    // ---------------------------------------------------------------------
    // COMBINE NETWORK RESULTS
    // ---------------------------------------------------------------------

    const requests = phaseReports.flatMap((phase) => phase.requests);

    const analysis = analyzeNetworkRequests(requests);

    // ---------------------------------------------------------------------
    // UI VALIDATION
    // ---------------------------------------------------------------------

    const uiChecks = [
      createCheck(
        "Cart contains selected product",
        containsOnlyProduct(cartProducts, PRODUCT_NAME),
        `Cart products: ${cartProducts.join(", ") || "none"}`,
      ),

      createCheck("Checkout Information page opened", informationOpened),

      createCheck("Checkout Overview page opened", overviewOpened),

      createCheck(
        "Checkout Overview contains selected product",
        containsOnlyProduct(summaryProducts, PRODUCT_NAME),
        `Overview products: ${summaryProducts.join(", ") || "none"}`,
      ),

      createCheck("Checkout Complete page opened", completeOpened),

      createCheck(
        "Order confirmation displayed",
        completeHeader === ORDER_CONFIRMATION_TEXT,
        `Actual confirmation: ${completeHeader}`,
      ),
    ];

    // ---------------------------------------------------------------------
    // NETWORK VALIDATION
    // ---------------------------------------------------------------------

    const networkChecks = createNetworkHealthChecks(analysis, phaseReports);

    // ---------------------------------------------------------------------
    // NETWORK REPORT
    // ---------------------------------------------------------------------

    displayNetworkReport(
      "NET-006",
      phaseReports,
      requests,
      analysis,
      uiChecks,
      networkChecks,
    );

    // ---------------------------------------------------------------------
    // ASSERTIONS
    // ---------------------------------------------------------------------

    assertChecks(uiChecks, "NET-006", "UI");

    assertNetworkHealth(analysis, "NET-006", phaseReports);

    console.log("\nNET-006: PASS");
  });
});

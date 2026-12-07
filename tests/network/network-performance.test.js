const assert = require("node:assert/strict");
const { afterEach, beforeEach, describe, it } = require("mocha");
const { until } = require("selenium-webdriver");

const config = require("../../config/config");
const createDriver = require("../../config/driver");
const LoginPage = require("../../pages/LoginPage");
const InventoryPage = require("../../pages/InventoryPage");

const {
  getNetworkEvents,
  buildNetworkRequests,
  filterRequestsByOrigin,
} = require("../../utils/networkHelper");

const TEST_ID = "NET-007";
const EXPECTED_PRODUCT_COUNT = 6;
const TEST_TIMEOUT_MS = 60000;

const CAPTURE_OPTIONS = {
  quietMs: 500,
  maxWaitMs: 8000,
  pollIntervalMs: 100,
};

const API_TYPES = new Set(["XHR", "Fetch", "Preflight"]);

// -----------------------------------------------------------------------------
// GENERAL UTILITIES
// -----------------------------------------------------------------------------

function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round(value) {
  return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
}

function getStatus(request) {
  return toNumber(request.status) ?? toNumber(request.networkStatusCode);
}

function getSameOriginResources(resources, baseUrl) {
  const origin = new URL(baseUrl).origin;

  return resources.filter((resource) => {
    try {
      return new URL(resource.name).origin === origin;
    } catch {
      return false;
    }
  });
}

// -----------------------------------------------------------------------------
// CDP NETWORK EVENT COLLECTION
// -----------------------------------------------------------------------------

async function drainNetworkEvents(driver) {
  await getNetworkEvents(driver);
}

function updatePendingRequests(events, pendingIds) {
  for (const event of events) {
    const requestId = event.params?.requestId;

    if (!requestId) continue;

    if (event.method === "Network.requestWillBeSent") {
      pendingIds.add(requestId);
    } else if (
      event.method === "Network.loadingFinished" ||
      event.method === "Network.loadingFailed"
    ) {
      pendingIds.delete(requestId);
    }
  }
}

async function collectNetworkEventsUntilQuiet(driver, options = {}) {
  const settings = { ...CAPTURE_OPTIONS, ...options };

  const events = [];
  const pendingIds = new Set();

  const startedAt = Date.now();
  let lastEventAt = startedAt;

  while (Date.now() - startedAt < settings.maxWaitMs) {
    const batch = await getNetworkEvents(driver);

    if (batch.length) {
      events.push(...batch);
      updatePendingRequests(batch, pendingIds);
      lastEventAt = Date.now();
    }

    if (Date.now() - lastEventAt >= settings.quietMs && pendingIds.size === 0) {
      break;
    }

    await driver.sleep(settings.pollIntervalMs);
  }

  return {
    events,
    pendingRequestCount: pendingIds.size,
    collectionDurationMs: Date.now() - startedAt,
  };
}

// -----------------------------------------------------------------------------
// PAGE READINESS
// -----------------------------------------------------------------------------

async function waitForDocumentReady(driver) {
  await driver.wait(
    () => driver.executeScript(() => document.readyState === "complete"),
    config.timeouts.explicit,
    "Dokumen belum selesai dimuat",
  );
}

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
    config.timeouts.explicit,
    "Enam gambar produk inventory belum selesai dimuat",
  );
}

// -----------------------------------------------------------------------------
// BROWSER PERFORMANCE API
// -----------------------------------------------------------------------------

async function readBrowserPerformance(driver, baseUrl) {
  const data = await driver.executeScript(() => {
    const entry = performance.getEntriesByType("navigation")[0] || null;

    const navigation = entry
      ? {
          name: entry.name,
          requestStartMs: entry.requestStart,
          responseStartMs: entry.responseStart,
          responseEndMs: entry.responseEnd,
          domContentLoadedMs: entry.domContentLoadedEventEnd,
          loadEventEndMs: entry.loadEventEnd,
          durationMs: entry.duration,
          transferSizeBytes: entry.transferSize,
          encodedBodySizeBytes: entry.encodedBodySize,
          decodedBodySizeBytes: entry.decodedBodySize,
        }
      : null;

    const resources = performance.getEntriesByType("resource").map((item) => ({
      name: item.name,
      initiatorType: item.initiatorType,
      startTimeMs: item.startTime,
      durationMs: item.duration,
      requestStartMs: item.requestStart,
      responseStartMs: item.responseStart,
      responseEndMs: item.responseEnd,
      transferSizeBytes: item.transferSize,
      encodedBodySizeBytes: item.encodedBodySize,
      decodedBodySizeBytes: item.decodedBodySize,
      nextHopProtocol: item.nextHopProtocol,
    }));

    return {
      navigation,
      resources,
      totalResourceEntries: resources.length,
    };
  });

  return {
    navigation: data.navigation,
    resources: getSameOriginResources(data.resources, baseUrl),
    totalResourceEntries: data.totalResourceEntries,
  };
}

// -----------------------------------------------------------------------------
// RESOURCE CLASSIFICATION
// -----------------------------------------------------------------------------

function getRequestUrls(request) {
  const urls = [request.url, request.initialUrl];

  for (const redirect of request.redirects || []) {
    urls.push(redirect.url, redirect.fromUrl, redirect.toUrl);
  }

  return urls.filter((url) => typeof url === "string" && url.length > 0);
}

function createRequestLookup(requests) {
  const lookup = new Map();

  for (const request of requests) {
    for (const url of getRequestUrls(request)) {
      lookup.set(url, request);
    }
  }

  return lookup;
}

function classifyInitiator(initiatorType) {
  const types = {
    img: "Image",
    image: "Image",
    script: "Script",
    css: "Stylesheet",
    font: "Font",
    fetch: "Fetch",
    xmlhttprequest: "XHR",
    video: "Media",
    audio: "Media",
  };

  return types[String(initiatorType || "").toLowerCase()] || "Other";
}

function enrichResources(resources, requests) {
  const requestLookup = createRequestLookup(requests);

  return resources.map((resource) => {
    const request = requestLookup.get(resource.name);

    return {
      ...resource,
      resourceType: request?.type || classifyInitiator(resource.initiatorType),
      status: request ? getStatus(request) : null,
      mimeType: request?.mimeType || "Unknown",
      protocol: request?.protocol || resource.nextHopProtocol || "Unknown",
      cdpEncodedBytes: toNumber(request?.encodedDataLength),
      finished: request?.finished ?? null,
      servedFromCache:
        request?.servedFromCache === true || request?.fromDiskCache === true,
    };
  });
}

// -----------------------------------------------------------------------------
// STATISTICS
// -----------------------------------------------------------------------------

function calculateStats(values) {
  const sorted = values
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);

  if (!sorted.length) {
    return {
      samples: 0,
      min: null,
      average: null,
      median: null,
      p95: null,
      max: null,
    };
  }

  const middle = Math.floor(sorted.length / 2);

  const median =
    sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];

  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);

  const average = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;

  return {
    samples: sorted.length,
    min: round(sorted[0]),
    average: round(average),
    median: round(median),
    p95: round(sorted[p95Index]),
    max: round(sorted[sorted.length - 1]),
  };
}

function sumKnownBytes(resources, property) {
  const values = resources
    .map((resource) => toNumber(resource[property]))
    .filter((value) => value !== null && value >= 0);

  return {
    samples: values.length,
    totalBytes: values.length ? values.reduce((sum, value) => sum + value, 0) : null,
  };
}

function toKB(bytes) {
  return bytes === null ? "N/A" : round(bytes / 1024);
}

// -----------------------------------------------------------------------------
// RESOURCE ANALYSIS
// -----------------------------------------------------------------------------

function summarizeByResourceType(resources) {
  const groups = new Map();

  for (const resource of resources) {
    const type = resource.resourceType || "Unknown";

    if (!groups.has(type)) {
      groups.set(type, []);
    }

    groups.get(type).push(resource);
  }

  return Array.from(groups.entries()).map(([type, items]) => {
    const transfer = sumKnownBytes(items, "transferSizeBytes");
    const encoded = sumKnownBytes(items, "encodedBodySizeBytes");
    const decoded = sumKnownBytes(items, "decodedBodySizeBytes");

    const duration = calculateStats(items.map((item) => item.durationMs));

    return {
      ResourceType: type,
      Count: items.length,
      TransferKB: toKB(transfer.totalBytes),
      EncodedBodyKB: toKB(encoded.totalBytes),
      DecodedBodyKB: toKB(decoded.totalBytes),
      AverageDurationMs: duration.average ?? "N/A",
    };
  });
}

function summarizeMimeTypes(requests) {
  const counts = new Map();

  for (const request of requests) {
    const mime = request.mimeType || "Unknown";

    counts.set(mime, (counts.get(mime) || 0) + 1);
  }

  return Array.from(counts.entries()).map(([mime, count]) => ({
    MimeType: mime,
    Count: count,
  }));
}

// -----------------------------------------------------------------------------
// NETWORK HEALTH
// -----------------------------------------------------------------------------

function analyzeRequests(requests) {
  const httpErrors = requests.filter((request) => {
    const status = getStatus(request);

    return status !== null && status >= 400 && status <= 599;
  });

  const failedRequests = requests.filter(
    (request) => request.failed === true && request.canceled !== true,
  );

  const canceledRequests = requests.filter((request) => request.canceled === true);

  const incompleteRequests = requests.filter(
    (request) =>
      request.failed !== true &&
      request.canceled !== true &&
      (getStatus(request) === null || request.finished !== true),
  );

  const successfulResponses = requests.filter((request) => {
    const status = getStatus(request);

    return status !== null && status >= 200 && status <= 299;
  });

  const apiRequests = requests.filter((request) => API_TYPES.has(request.type));

  const requestsByType = requests.reduce((summary, request) => {
    const type = request.type || "Other";

    summary[type] = (summary[type] || 0) + 1;

    return summary;
  }, {});

  return {
    httpErrors,
    failedRequests,
    canceledRequests,
    incompleteRequests,
    successfulResponses,
    apiRequests,
    requestsByType,
  };
}

function assertNetworkHealth(analysis) {
  assert.deepEqual(
    analysis.httpErrors.map((request) => ({
      url: request.url,
      status: getStatus(request),
    })),
    [],
    `${TEST_ID}: ditemukan HTTP response 4xx/5xx`,
  );

  assert.deepEqual(
    analysis.failedRequests.map((request) => ({
      url: request.url,
      error: request.errorText,
    })),
    [],
    `${TEST_ID}: ditemukan failed network request`,
  );

  assert.deepEqual(
    analysis.incompleteRequests.map((request) => ({
      url: request.url,
      status: getStatus(request),
      finished: request.finished,
    })),
    [],
    `${TEST_ID}: ditemukan incomplete network request`,
  );
}

// -----------------------------------------------------------------------------
// OPTIONAL PERFORMANCE BUDGETS
// -----------------------------------------------------------------------------

function readOptionalBudget(name) {
  const raw = process.env[name];

  if (raw === undefined || raw.trim() === "") {
    return null;
  }

  const value = Number(raw);

  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} harus berupa angka positif.`);
  }

  return value;
}

function validatePerformanceBudgets(navigation, resources) {
  const maxLoadTimeMs = readOptionalBudget("NET007_MAX_LOAD_TIME_MS");

  const maxTransferKb = readOptionalBudget("NET007_MAX_TRANSFER_KB");

  if (maxLoadTimeMs !== null) {
    const loadTime = toNumber(navigation?.loadEventEndMs);

    assert.ok(
      loadTime !== null && loadTime > 0,
      "Navigation load timing tidak tersedia.",
    );

    assert.ok(
      loadTime <= maxLoadTimeMs,
      `Load time ${loadTime} ms melebihi budget ${maxLoadTimeMs} ms.`,
    );
  }

  if (maxTransferKb !== null) {
    const transfer = sumKnownBytes(resources, "transferSizeBytes");

    assert.ok(transfer.totalBytes !== null, "Resource transfer size tidak tersedia.");

    assert.ok(
      transfer.totalBytes / 1024 <= maxTransferKb,
      `Resource transfer ${round(transfer.totalBytes / 1024)} KB melebihi budget ${maxTransferKb} KB.`,
    );
  }

  return {
    maxLoadTimeMs,
    maxTransferKb,
  };
}

// -----------------------------------------------------------------------------
// REPORTING
// -----------------------------------------------------------------------------

function displayNavigationTiming(navigation) {
  console.log("\n=== NAVIGATION TIMING: INITIAL LOGIN DOCUMENT ===");

  if (!navigation) {
    console.log("Navigation Timing entry tidak tersedia.");
    return;
  }

  const requestToFirstByte =
    navigation.requestStartMs > 0
      ? navigation.responseStartMs - navigation.requestStartMs
      : null;

  const responseDownload =
    navigation.responseEndMs >= navigation.responseStartMs
      ? navigation.responseEndMs - navigation.responseStartMs
      : null;

  console.table({
    TimeToFirstByteMs: round(navigation.responseStartMs),
    RequestToFirstByteMs: round(requestToFirstByte),
    ResponseDownloadMs: round(responseDownload),
    DOMContentLoadedMs: round(navigation.domContentLoadedMs),
    LoadEventEndMs: round(navigation.loadEventEndMs),
    NavigationDurationMs: round(navigation.durationMs),
    NavigationTransferKB: toKB(toNumber(navigation.transferSizeBytes)),
  });
}

function displayRequestTable(requests) {
  console.log("\n=== CAPTURED NETWORK REQUESTS ===");

  if (!requests.length) {
    console.log("Tidak ada same-origin request yang tertangkap.");
    return;
  }

  console.table(
    requests.map((request) => ({
      Method: request.method || "-",
      Type: request.type || "Other",
      Status: getStatus(request) ?? "Unknown",
      MIME: request.mimeType || "Unknown",
      Protocol: request.protocol || "Unknown",
      DurationMs: request.durationMs ?? "N/A",
      EncodedBytes: request.encodedDataLength ?? "N/A",
      Finished: request.finished === true,
      Failed: request.failed === true,
      URL: request.url || "-",
    })),
  );
}

function displayResourceReport(resources) {
  console.log("\n=== RESOURCE TIMING SUMMARY ===");

  const duration = calculateStats(resources.map((item) => item.durationMs));

  const transfer = sumKnownBytes(resources, "transferSizeBytes");
  const encoded = sumKnownBytes(resources, "encodedBodySizeBytes");
  const decoded = sumKnownBytes(resources, "decodedBodySizeBytes");

  console.table({
    ResourceCount: resources.length,
    DurationSamples: duration.samples,
    MinDurationMs: duration.min ?? "N/A",
    AverageDurationMs: duration.average ?? "N/A",
    MedianDurationMs: duration.median ?? "N/A",
    P95DurationMs: duration.p95 ?? "N/A",
    MaxDurationMs: duration.max ?? "N/A",
    TransferSizeSamples: transfer.samples,
    TotalTransferKB: toKB(transfer.totalBytes),
    EncodedBodyKB: toKB(encoded.totalBytes),
    DecodedBodyKB: toKB(decoded.totalBytes),
  });

  console.log("\n=== RESOURCE TYPE BREAKDOWN ===");
  console.table(summarizeByResourceType(resources));

  console.log("\n=== TOP 10 LARGEST RESOURCES ===");

  const largest = resources
    .filter((item) => Number.isFinite(item.transferSizeBytes))
    .sort((a, b) => b.transferSizeBytes - a.transferSizeBytes)
    .slice(0, 10);

  if (!largest.length) {
    console.log("Transfer size tidak tersedia pada Resource Timing entries.");
  } else {
    console.table(
      largest.map((item) => ({
        Type: item.resourceType,
        TransferKB: toKB(item.transferSizeBytes),
        EncodedBodyKB: toKB(item.encodedBodySizeBytes),
        DecodedBodyKB: toKB(item.decodedBodySizeBytes),
        DurationMs: round(item.durationMs),
        URL: item.name,
      })),
    );
  }
}

function displayNetworkHealth(requests, analysis, captureInfo, inventoryCount) {
  console.log("\n=== NETWORK REQUEST DISTRIBUTION ===");

  console.table(
    Object.entries(analysis.requestsByType).map(([type, count]) => ({
      ResourceType: type,
      Count: count,
    })),
  );

  console.log("\n=== MIME TYPE DISTRIBUTION ===");

  const mimeTypes = summarizeMimeTypes(requests);

  if (mimeTypes.length) {
    console.table(mimeTypes);
  } else {
    console.log("Tidak ada MIME type yang berhasil diamati.");
  }

  console.log("\n=== NETWORK HEALTH ===");

  console.table({
    TotalRequests: requests.length,
    SuccessfulResponses: analysis.successfulResponses.length,
    APIRequests: analysis.apiRequests.length,
    HttpErrors: analysis.httpErrors.length,
    FailedRequests: analysis.failedRequests.length,
    CanceledRequests: analysis.canceledRequests.length,
    IncompleteRequests: analysis.incompleteRequests.length,
    PendingAtCaptureEnd: captureInfo.pendingRequestCount,
    InventoryProductsDisplayed: inventoryCount,
  });
}

function displayFinalAssessment(report) {
  const { requests, resources, analysis, navigation, captureInfo, budgets } = report;

  const health =
    analysis.httpErrors.length === 0 &&
    analysis.failedRequests.length === 0 &&
    analysis.incompleteRequests.length === 0
      ? "NO_ERRORS_OBSERVED"
      : "ISSUES_FOUND";

  console.log("\n=== FINAL ASSESSMENT ===");

  console.table({
    NetworkRequestsObserved: requests.length ? "YES" : "NO",
    ResourceTimingEntries: resources.length,
    NavigationTimingAvailable: navigation ? "YES" : "NO",
    APIActivity: analysis.apiRequests.length ? "OBSERVED" : "NOT_OBSERVED",
    NetworkHealth: health,
    PendingAtCaptureEnd: captureInfo.pendingRequestCount,
    LoadTimeBudget: budgets.maxLoadTimeMs ?? "NOT_CONFIGURED",
    TransferBudgetKB: budgets.maxTransferKb ?? "NOT_CONFIGURED",
  });

  console.log(
    "Catatan: Navigation Timing mengukur dokumen login awal; halaman inventory SauceDemo merupakan navigasi client-side.",
  );

  console.log(
    "Catatan: transferSize 0 dapat terjadi karena cache browser dan bukan otomatis berarti gagal.",
  );

  console.log(
    "Catatan: pengukuran ini mengamati performa browser/resource, bukan waktu proses server secara langsung.",
  );
}

function displayReport(report) {
  console.log("\n====================================================");
  console.log(`${TEST_ID}: NETWORK PERFORMANCE & RESOURCE ANALYSIS`);
  console.log("====================================================");

  displayNavigationTiming(report.navigation);
  displayRequestTable(report.requests);
  displayResourceReport(report.resources);

  displayNetworkHealth(
    report.requests,
    report.analysis,
    report.captureInfo,
    report.inventoryCount,
  );

  displayFinalAssessment(report);

  console.log("====================================================\n");
}

// -----------------------------------------------------------------------------
// NET-007 TEST SUITE
// -----------------------------------------------------------------------------

describe("NET-007 - Network Performance and Resource Analysis", function () {
  this.timeout(TEST_TIMEOUT_MS);

  let driver;

  beforeEach(async function () {
    config.validateCredentials();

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

  it("menganalisis navigation timing, resource size, response duration, dan network health", async function () {
    const loginPage = new LoginPage(driver);
    const inventoryPage = new InventoryPage(driver);

    // Clear Chrome startup events.
    await drainNetworkEvents(driver);

    // Capture initial login document navigation.
    await loginPage.open();

    await driver.wait(
      until.elementLocated(loginPage.loginButton),
      config.timeouts.explicit,
      "Login page tidak berhasil dimuat",
    );

    await waitForDocumentReady(driver);

    const loginCapture = await collectNetworkEventsUntilQuiet(driver);

    // Capture login and inventory resource loading.
    await loginPage.login(config.credentials.username, config.credentials.password);

    await driver.wait(
      until.urlContains("/inventory.html"),
      config.timeouts.explicit,
      "Login tidak berhasil membuka halaman inventory",
    );

    await inventoryPage.waitUntilLoaded();
    await waitForInventoryImages(driver);

    const inventoryCapture = await collectNetworkEventsUntilQuiet(driver);

    const allEvents = [...loginCapture.events, ...inventoryCapture.events];

    const allRequests = buildNetworkRequests(allEvents);

    const requests = filterRequestsByOrigin(allRequests, config.baseUrl);

    const browserPerformance = await readBrowserPerformance(driver, config.baseUrl);

    const resources = enrichResources(browserPerformance.resources, requests);

    const analysis = analyzeRequests(requests);

    const inventoryCount = await inventoryPage.getProductCount();

    const captureInfo = {
      pendingRequestCount:
        loginCapture.pendingRequestCount + inventoryCapture.pendingRequestCount,

      loginCollectionDurationMs: loginCapture.collectionDurationMs,

      inventoryCollectionDurationMs: inventoryCapture.collectionDurationMs,

      totalBrowserResourceEntries: browserPerformance.totalResourceEntries,
    };

    const budgets = validatePerformanceBudgets(browserPerformance.navigation, resources);

    const report = {
      requests,
      resources,
      analysis,
      navigation: browserPerformance.navigation,
      captureInfo,
      inventoryCount,
      budgets,
    };

    displayReport(report);

    // Validate captured network evidence.
    assert.ok(
      requests.length > 0,
      `${TEST_ID}: tidak ada same-origin request yang tertangkap`,
    );

    assert.ok(
      browserPerformance.navigation,
      `${TEST_ID}: Navigation Timing entry tidak ditemukan`,
    );

    assert.ok(
      resources.length > 0,
      `${TEST_ID}: Resource Timing tidak menghasilkan same-origin resource`,
    );

    assert.ok(
      requests.some(
        (request) => request.type === "Document" && getStatus(request) === 200,
      ),
      `${TEST_ID}: main document dengan HTTP 200 tidak ditemukan`,
    );

    assert.equal(
      inventoryCount,
      EXPECTED_PRODUCT_COUNT,
      `${TEST_ID}: jumlah produk inventory tidak sesuai`,
    );

    assertNetworkHealth(analysis);

    console.log(`${TEST_ID}: PASS`);
  });
});

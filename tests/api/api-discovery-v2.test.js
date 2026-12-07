const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const { describe, it, beforeEach, afterEach } = require("mocha");

const { By, until } = require("selenium-webdriver");

const config = require("../../config/config");
const createDriver = require("../../config/driver");

const LoginPage = require("../../pages/LoginPage");
const InventoryPage = require("../../pages/InventoryPage");
const CartPage = require("../../pages/CartPage");
const CheckoutPage = require("../../pages/CheckoutPage");
const MenuPage = require("../../pages/MenuPage");

const { getNetworkEvents, buildNetworkRequests } = require("../../utils/networkHelper");

const {
  toSafeRequestRecord,
  groupApiEndpoints,
  buildClassificationSummary,
} = require("../../utils/requestClassifier");

// ============================================================
// CONFIGURATION
// ============================================================

const TEST_TIMEOUT_MS = 300000;

const CAPTURE_OPTIONS = {
  quietMs: 700,
  maxWaitMs: 5000,
  pollIntervalMs: 100,
  maxDrainBatches: 10,
};

const PRODUCT_NAME = "Sauce Labs Backpack";
const CHECKOUT_COMPLETE_TEXT = "Thank you for your order!";

let driver = null;

let loginPage = null;
let inventoryPage = null;
let cartPage = null;
let checkoutPage = null;
let menuPage = null;

// ============================================================
// DIAGNOSTIC UTILITIES
// ============================================================

function sanitizeDiagnosticText(value) {
  let text = String(value ?? "");

  const secrets = [
    config.credentials?.password,
    config.credentials?.invalidPassword,
  ].filter((value) => typeof value === "string" && value.length > 0);

  for (const secret of secrets) {
    text = text.split(secret).join("[REDACTED]");
  }

  // Jangan menyimpan query string atau URL lengkap.
  text = text.replace(/https?:\/\/[^\s)'"`]+/gi, (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      return "[URL]";
    }
  });

  return text;
}

function getErrorDetails(error) {
  if (!error) return null;

  const stackLines = String(error.stack || "")
    .split("\n")
    .slice(0, 10)
    .map(sanitizeDiagnosticText);

  return {
    name: error.name || "Error",
    message: sanitizeDiagnosticText(error.message || error),
    step: error.discoveryStep || null,
    stack: stackLines.join("\n"),
  };
}

async function withStep(stepName, action) {
  try {
    return await action();
  } catch (error) {
    if (error && typeof error === "object") {
      error.discoveryStep = stepName;
    }

    throw error;
  }
}

// ============================================================
// PAGE OBJECT INITIALIZATION
// ============================================================

function initializePageObjects() {
  loginPage = new LoginPage(driver);
  inventoryPage = new InventoryPage(driver);
  cartPage = new CartPage(driver);
  checkoutPage = new CheckoutPage(driver);
  menuPage = new MenuPage(driver);
}

function clearPageObjects() {
  loginPage = null;
  inventoryPage = null;
  cartPage = null;
  checkoutPage = null;
  menuPage = null;
}

// ============================================================
// PAGE AND WORKFLOW HELPERS
// ============================================================

async function waitForDocumentReady() {
  await driver.wait(
    () => driver.executeScript(() => document.readyState === "complete"),
    config.timeouts.explicit,
    "Dokumen belum selesai dimuat",
  );
}

async function waitForPath(expectedPath) {
  const expectedOrigin = new URL(config.baseUrl).origin;

  const normalizedExpectedPath = expectedPath.replace(/\/+$/, "") || "/";

  await driver.wait(
    async () => {
      try {
        const current = new URL(await driver.getCurrentUrl());

        const currentPath = current.pathname.replace(/\/+$/, "") || "/";

        return (
          current.origin === expectedOrigin && currentPath === normalizedExpectedPath
        );
      } catch {
        return false;
      }
    },
    config.timeouts.explicit,
    `Tidak berhasil membuka halaman ${expectedPath}`,
  );
}

async function openLoginPage() {
  await loginPage.open();

  await driver.wait(
    until.elementLocated(loginPage.loginButton),
    config.timeouts.explicit,
    "Login button tidak ditemukan",
  );

  await waitForDocumentReady();
}

async function loginSuccessfully() {
  await withStep("Open login page", openLoginPage);

  await withStep("Submit valid login", async () => {
    await loginPage.login(config.credentials.username, config.credentials.password);
  });

  await withStep("Wait for inventory page", async () => {
    await waitForPath("/inventory.html");
    await inventoryPage.waitUntilLoaded();
  });
}

async function addProductToCart() {
  const currentButtonText = await inventoryPage.getProductButtonText(PRODUCT_NAME);

  const currentBadgeCount = await inventoryPage.getCartBadgeCount();

  if (currentButtonText !== "Add to cart" || currentBadgeCount !== 0) {
    throw new Error(
      `Precondition add-to-cart tidak bersih: button=${currentButtonText}, badge=${currentBadgeCount}`,
    );
  }

  await inventoryPage.addProductToCart(PRODUCT_NAME);

  await inventoryPage.waitForProductButtonText(PRODUCT_NAME, "Remove");

  await inventoryPage.waitForCartBadgeCount(1);
}

async function prepareCart() {
  await withStep("Login before cart preparation", loginSuccessfully);

  await withStep("Add product before cart preparation", addProductToCart);

  await withStep("Open cart page", async () => {
    await cartPage.openCart();
  });

  await withStep("Verify prepared cart contents", async () => {
    const products = await cartPage.getProductNames();

    assert.deepEqual(
      products,
      [PRODUCT_NAME],
      "Cart tidak berisi produk yang diharapkan",
    );
  });
}

async function prepareCheckoutInformation() {
  await withStep("Validate checkout test data", async () => {
    config.validateCheckoutInfo();
  });

  await prepareCart();

  await withStep("Open checkout information page", async () => {
    await cartPage.clickCheckout();

    await waitForPath("/checkout-step-one.html");

    await checkoutPage.waitForInformationPage();
  });
}

async function prepareCheckoutOverview() {
  await prepareCheckoutInformation();

  await withStep("Fill checkout information", async () => {
    await checkoutPage.fillInformation(
      config.checkoutInfo.firstName,
      config.checkoutInfo.lastName,
      config.checkoutInfo.postalCode,
    );
  });

  await withStep("Open checkout overview page", async () => {
    await checkoutPage.continue();

    await waitForPath("/checkout-step-two.html");

    await checkoutPage.waitForOverview();
  });
}

// ============================================================
// NETWORK EVENT COLLECTION
// ============================================================

async function drainNetworkEvents() {
  // Performance log merupakan destructive read.
  // Simpan event setup; jangan dibuang karena lifecycle event request
  // dapat berlanjut setelah action dimulai.
  const events = [];

  for (let index = 0; index < CAPTURE_OPTIONS.maxDrainBatches; index += 1) {
    const batch = await getNetworkEvents(driver);

    if (!batch.length) break;

    events.push(...batch);
  }

  return events;
}

function getRequestAttributionTimestampMs(request) {
  if (request?.started === true) {
    if (Number.isFinite(request.startedAtLog)) {
      return request.startedAtLog;
    }

    if (Number.isFinite(request.startedAtWallTime)) {
      return request.startedAtWallTime * 1000;
    }
  } else {
    if (Number.isFinite(request?.firstObservedAtLog)) {
      return request.firstObservedAtLog;
    }

    if (Number.isFinite(request?.firstObservedAtWallTime)) {
      return request.firstObservedAtWallTime * 1000;
    }
  }

  return null;
}

function selectActionWindowRequests(rawRequests, actionStartedAtMs) {
  if (!Number.isFinite(actionStartedAtMs)) {
    return {
      requests: rawRequests.map((request) => ({
        ...request,
        captureAttribution: "SETUP_PARTIAL",
      })),
      excludedSetupRequestCount: 0,
      unknownTimestampRequestCount: 0,
      orphanEventCount: rawRequests.filter((request) => request.started !== true).length,
    };
  }

  const selected = [];
  let excludedSetupRequestCount = 0;
  let unknownTimestampRequestCount = 0;
  let orphanEventCount = 0;

  for (const request of rawRequests) {
    const timestampMs = getRequestAttributionTimestampMs(request);

    if (timestampMs === null) {
      // Jangan hilangkan data yang tidak memiliki clock. Simpan dengan
      // attribution UNKNOWN agar dapat diaudit, bukan dianggap action pasti.
      unknownTimestampRequestCount += 1;
      if (request.started !== true) orphanEventCount += 1;

      selected.push({
        ...request,
        captureAttribution: "UNKNOWN_TIMESTAMP",
      });
      continue;
    }

    if (timestampMs < actionStartedAtMs) {
      excludedSetupRequestCount += 1;
      continue;
    }

    const isOrphan = request.started !== true;
    if (isOrphan) orphanEventCount += 1;

    selected.push({
      ...request,
      captureAttribution: isOrphan ? "ACTION_ORPHAN_EVENT" : "ACTION_REQUEST",
    });
  }

  return {
    requests: selected,
    excludedSetupRequestCount,
    unknownTimestampRequestCount,
    orphanEventCount,
  };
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

async function collectNetworkEvents() {
  const events = [];
  const pendingIds = new Set();

  const startedAt = Date.now();

  let lastEventAt = startedAt;
  let quietPeriodReached = false;

  while (Date.now() - startedAt < CAPTURE_OPTIONS.maxWaitMs) {
    const batch = await getNetworkEvents(driver);

    if (batch.length > 0) {
      events.push(...batch);

      updatePendingRequests(batch, pendingIds);

      lastEventAt = Date.now();
    }

    // Jangan menunggu pending telemetry tanpa batas.
    // Simpan jumlah pending untuk laporan.
    if (Date.now() - lastEventAt >= CAPTURE_OPTIONS.quietMs) {
      quietPeriodReached = true;
      break;
    }

    const remaining = CAPTURE_OPTIONS.maxWaitMs - (Date.now() - startedAt);

    if (remaining <= 0) break;

    await driver.sleep(Math.min(CAPTURE_OPTIONS.pollIntervalMs, remaining));
  }

  return {
    events,
    completed: quietPeriodReached,
    quietPeriodReached,
    timedOut: !quietPeriodReached,
    pendingRequestCount: pendingIds.size,
    collectionDurationMs: Date.now() - startedAt,
  };
}

// ============================================================
// REQUEST PROCESSING
// ============================================================

function processNetworkEvents(events, actionStartedAtMs) {
  const rawRequests = buildNetworkRequests(events);
  const selection = selectActionWindowRequests(rawRequests, actionStartedAtMs);

  const logicalRawRequests = selection.requests.filter(
    (request) => request.started === true,
  );

  const orphanRawEvents = selection.requests.filter(
    (request) => request.started !== true,
  );

  const requests = logicalRawRequests.map((request) => ({
    ...toSafeRequestRecord(request, config.baseUrl),
    captureAttribution: request.captureAttribution || "ACTION_REQUEST",
  }));

  const orphanEventRecords = orphanRawEvents.map((request) => ({
    ...toSafeRequestRecord(request, config.baseUrl),
    captureAttribution: request.captureAttribution || "ACTION_ORPHAN_EVENT",
  }));

  return {
    requests,
    orphanEventRecords,
    diagnostics: {
      reconstructedRequestRecords: rawRequests.length,
      selectedRequestRecords: selection.requests.length,
      logicalRequestCount: requests.length,
      orphanEventCount: orphanEventRecords.length,
      excludedSetupRequestCount: selection.excludedSetupRequestCount,
      unknownTimestampRequestCount: selection.unknownTimestampRequestCount,
    },
  };
}

function getScenarioNetworkSummary(requests, collection, orphanEventRecords = []) {
  const apiEndpoints = groupApiEndpoints(requests);

  const classification = buildClassificationSummary(requests, apiEndpoints);

  return {
    ...classification,

    // Orphan lifecycle records are diagnostics, not logical HTTP requests.
    orphanEvents: orphanEventRecords.length,
    observedNetworkRecords:
      classification.totalNetworkRequests + orphanEventRecords.length,

    uniqueApiEndpoints:
      classification.uniqueFirstPartyApiEndpoints +
      classification.uniqueThirdPartyApiEndpoints,

    http4xx5xx: requests.filter(
      (request) =>
        request.status !== null && request.status >= 400 && request.status <= 599,
    ).length,

    failedRequests: requests.filter((request) => request.failed).length,

    canceledRequests: requests.filter((request) => request.canceled).length,

    noApiRequestObserved:
      classification.firstPartyApiRequests + classification.thirdPartyApiRequests === 0,

    pendingAtCaptureEnd: collection.pendingRequestCount,
  };
}

// ============================================================
// SCENARIO EXECUTION ENGINE
// ============================================================

async function captureScenario(scenario) {
  const startedAt = Date.now();

  let setupError = null;
  let actionError = null;
  let validationError = null;
  let collectionError = null;
  let cleanupError = null;

  let collection = {
    events: [],
    completed: false,
    quietPeriodReached: false,
    timedOut: false,
    pendingRequestCount: 0,
    collectionDurationMs: 0,
  };

  let requests = [];
  let orphanEventRecords = [];
  let setupEvents = [];
  let actionStartedAtMs = null;
  let captureDiagnostics = {
    setupEventsPreserved: 0,
    actionEventsCollected: 0,
    combinedEvents: 0,
    reconstructedRequestRecords: 0,
    selectedRequestRecords: 0,
    excludedSetupRequestCount: 0,
    unknownTimestampRequestCount: 0,
    orphanEventCount: 0,
  };
  let captureScope = "ACTION_ONLY";

  // ----------------------------------------------------------
  // Create a fresh browser for this scenario.
  // ----------------------------------------------------------

  try {
    await withStep("Create isolated Chrome session", async () => {
      driver = await createDriver({
        captureNetwork: true,
      });

      initializePageObjects();
    });
  } catch (error) {
    setupError = error;
  }

  // ----------------------------------------------------------
  // Scenario setup.
  // ----------------------------------------------------------

  if (driver && !setupError) {
    try {
      await withStep("Scenario setup", async () => {
        if (scenario.setup) {
          await scenario.setup();
        }
      });
    } catch (error) {
      setupError = error;
    }
  }

  // ----------------------------------------------------------
  // Preserve setup events so in-flight requests can be reconstructed.
  // ----------------------------------------------------------

  if (driver) {
    try {
      setupEvents = await withStep("Preserve setup network events", drainNetworkEvents);
      captureDiagnostics.setupEventsPreserved = setupEvents.length;
    } catch (error) {
      if (!setupError) setupError = error;
    }
  }

  // ----------------------------------------------------------
  // Execute scenario action.
  // ----------------------------------------------------------

  if (driver && !setupError) {
    try {
      actionStartedAtMs = Date.now();

      await withStep("Scenario action", async () => {
        await scenario.action();
      });
    } catch (error) {
      actionError = error;
    }
  } else if (setupError) {
    captureScope = "SETUP_PARTIAL";
  }

  // ----------------------------------------------------------
  // Collect network events.
  // ----------------------------------------------------------

  if (driver) {
    try {
      collection = await collectNetworkEvents();

      const combinedEvents = [...setupEvents, ...collection.events];
      captureDiagnostics.actionEventsCollected = collection.events.length;
      captureDiagnostics.combinedEvents = combinedEvents.length;

      const processed = processNetworkEvents(combinedEvents, actionStartedAtMs);

      requests = processed.requests;
      orphanEventRecords = processed.orphanEventRecords;
      captureDiagnostics = {
        ...captureDiagnostics,
        ...processed.diagnostics,
      };
    } catch (error) {
      collectionError = error;
    }
  }

  // ----------------------------------------------------------
  // Validate UI result.
  // ----------------------------------------------------------

  if (driver && !setupError && !actionError && !collectionError && scenario.validate) {
    try {
      await withStep("Scenario UI validation", async () => {
        await scenario.validate();
      });
    } catch (error) {
      validationError = error;
    }
  }

  // ----------------------------------------------------------
  // Close the isolated browser.
  // ----------------------------------------------------------

  if (driver) {
    try {
      await driver.quit();
    } catch (error) {
      cleanupError = error;
    } finally {
      driver = null;
      clearPageObjects();
    }
  }

  const errors = {
    setup: getErrorDetails(setupError),
    action: getErrorDetails(actionError),
    collection: getErrorDetails(collectionError),
    validation: getErrorDetails(validationError),
    cleanup: getErrorDetails(cleanupError),
  };

  const passed = !(
    setupError ||
    actionError ||
    collectionError ||
    validationError ||
    cleanupError
  );

  const apiEndpoints = groupApiEndpoints(requests);

  return {
    id: scenario.id,
    name: scenario.name,

    passed,
    result: passed ? "PASS" : "FAIL",

    captureScope,
    browserSessionIsolated: true,

    startedAt: new Date(startedAt).toISOString(),
    durationMs: Date.now() - startedAt,

    errors,

    networkCollection: {
      completed: collection.completed,
      quietPeriodReached: collection.quietPeriodReached,
      timedOut: collection.timedOut,
      pendingRequestCount: collection.pendingRequestCount,
      collectionDurationMs: collection.collectionDurationMs,
    },

    captureDiagnostics: {
      actionStartedAt: actionStartedAtMs
        ? new Date(actionStartedAtMs).toISOString()
        : null,
      ...captureDiagnostics,
    },

    networkSummary: getScenarioNetworkSummary(requests, collection, orphanEventRecords),

    apiEndpoints,
    requests,
    orphanEventRecords,
  };
}

// ============================================================
// DISCOVERY SCENARIOS
// ============================================================

function createScenarios() {
  return [
    // DISC-001: VALID LOGIN

    {
      id: "DISC-001",
      name: "Valid Login",

      setup: async () => {
        await openLoginPage();
      },

      action: async () => {
        await loginPage.login(config.credentials.username, config.credentials.password);

        await waitForPath("/inventory.html");

        await inventoryPage.waitUntilLoaded();
      },

      validate: async () => {
        assert.equal(
          await loginPage.isInventoryDisplayed(),
          true,
          "Inventory tidak ditampilkan setelah login",
        );
      },
    },

    // DISC-002: INVALID LOGIN

    {
      id: "DISC-002",
      name: "Invalid Login",

      setup: async () => {
        await openLoginPage();
      },

      action: async () => {
        await loginPage.login(
          config.credentials.invalidUsername,
          config.credentials.invalidPassword,
        );

        await driver.wait(
          until.elementLocated(loginPage.errorMessage),
          config.timeouts.explicit,
          "Pesan invalid login tidak muncul",
        );
      },

      validate: async () => {
        const message = await loginPage.getErrorMessage();

        assert.ok(message.trim().length > 0, "Pesan kesalahan login kosong");

        assert.equal(
          await loginPage.isInventoryDisplayed(),
          false,
          "Invalid login tidak seharusnya membuka inventory",
        );
      },
    },

    // DISC-003: LOCKED USER LOGIN

    {
      id: "DISC-003",
      name: "Locked User Login",

      setup: async () => {
        await openLoginPage();
      },

      action: async () => {
        await loginPage.login(
          config.credentials.lockedUsername,
          config.credentials.password,
        );

        await driver.wait(
          until.elementLocated(loginPage.errorMessage),
          config.timeouts.explicit,
          "Locked user error tidak muncul",
        );
      },

      validate: async () => {
        const message = await loginPage.getErrorMessage();

        assert.ok(
          message.toLowerCase().includes("locked"),
          "Pesan akun terkunci tidak ditemukan",
        );

        assert.equal(
          await loginPage.isInventoryDisplayed(),
          false,
          "Locked user tidak seharusnya membuka inventory",
        );
      },
    },

    // DISC-004: INVENTORY SORTING

    {
      id: "DISC-004",
      name: "Inventory Sorting",

      setup: async () => {
        await loginSuccessfully();
      },

      action: async () => {
        await inventoryPage.sortProducts("lohi");
      },

      validate: async () => {
        const selected = await inventoryPage.getSelectedSortValue();

        assert.equal(selected, "lohi", "Sorting low-to-high tidak berhasil");

        const prices = await inventoryPage.getProductPrices();

        assert.deepEqual(
          prices,
          [...prices].sort((a, b) => a - b),
          "Urutan harga produk tidak ascending",
        );
      },
    },

    // DISC-005: ADD PRODUCT TO CART

    {
      id: "DISC-005",
      name: "Add Product to Cart",

      setup: async () => {
        await loginSuccessfully();
      },

      action: async () => {
        await addProductToCart();
      },

      validate: async () => {
        assert.equal(await inventoryPage.getProductButtonText(PRODUCT_NAME), "Remove");

        assert.equal(await inventoryPage.getCartBadgeCount(), 1);
      },
    },

    // DISC-006: REMOVE PRODUCT FROM CART

    {
      id: "DISC-006",
      name: "Remove Product from Cart",

      setup: async () => {
        await loginSuccessfully();
        await addProductToCart();
      },

      action: async () => {
        const product = await inventoryPage.findProductCard(PRODUCT_NAME);

        const removeButton = await product.findElement(By.css("button"));

        assert.equal((await removeButton.getText()).trim(), "Remove");

        await removeButton.click();

        await inventoryPage.waitForProductButtonText(PRODUCT_NAME, "Add to cart");

        await inventoryPage.waitForCartBadgeCount(0);
      },

      validate: async () => {
        assert.equal(
          await inventoryPage.getProductButtonText(PRODUCT_NAME),
          "Add to cart",
        );

        assert.equal(await inventoryPage.getCartBadgeCount(), 0);
      },
    },

    // DISC-007: CHECKOUT INFORMATION

    {
      id: "DISC-007",
      name: "Checkout Information",

      setup: async () => {
        await prepareCart();
      },

      action: async () => {
        await cartPage.clickCheckout();

        await waitForPath("/checkout-step-one.html");

        await checkoutPage.waitForInformationPage();
      },

      validate: async () => {
        await waitForPath("/checkout-step-one.html");

        await checkoutPage.waitForInformationPage();
      },
    },

    // DISC-008: CHECKOUT OVERVIEW

    {
      id: "DISC-008",
      name: "Checkout Overview",

      setup: async () => {
        await prepareCheckoutInformation();

        await withStep("Fill checkout information", async () => {
          await checkoutPage.fillInformation(
            config.checkoutInfo.firstName,
            config.checkoutInfo.lastName,
            config.checkoutInfo.postalCode,
          );
        });
      },

      action: async () => {
        await checkoutPage.continue();

        await waitForPath("/checkout-step-two.html");

        await checkoutPage.waitForOverview();
      },

      validate: async () => {
        const products = await checkoutPage.getSummaryProductNames();

        assert.deepEqual(
          products,
          [PRODUCT_NAME],
          "Produk tidak sesuai dengan ringkasan checkout",
        );

        const totals = await checkoutPage.getOrderTotals();

        assert.ok(totals.subtotal > 0, "Subtotal pesanan tidak valid");

        assert.ok(totals.total >= totals.subtotal, "Total pesanan tidak valid");
      },
    },

    // DISC-009: FINISH CHECKOUT

    {
      id: "DISC-009",
      name: "Finish Checkout",

      setup: async () => {
        await prepareCheckoutOverview();
      },

      action: async () => {
        await checkoutPage.finishOrder();

        await waitForPath("/checkout-complete.html");

        await checkoutPage.waitForComplete();
      },

      validate: async () => {
        const confirmation = await checkoutPage.getCompleteHeader();

        assert.equal(
          confirmation,
          CHECKOUT_COMPLETE_TEXT,
          "Konfirmasi pesanan tidak sesuai",
        );
      },
    },

    // DISC-010: LOGOUT

    {
      id: "DISC-010",
      name: "Logout",

      setup: async () => {
        await loginSuccessfully();
        await menuPage.openMenu();
      },

      action: async () => {
        await menuPage.clickLogout();

        await driver.wait(
          until.elementLocated(loginPage.loginButton),
          config.timeouts.explicit,
          "Logout tidak kembali ke halaman login",
        );
      },

      validate: async () => {
        const currentUrl = await driver.getCurrentUrl();

        const actualPath = new URL(currentUrl).pathname.replace(/\/+$/, "") || "/";

        const expectedPath = new URL(config.baseUrl).pathname.replace(/\/+$/, "") || "/";

        assert.equal(
          actualPath,
          expectedPath,
          "Logout tidak mengembalikan pengguna ke halaman login",
        );
      },
    },
  ];
}

// ============================================================
// REPORT GENERATION
// ============================================================

function buildFinalReport(scenarioResults) {
  const allRequests = scenarioResults.flatMap((scenario) => scenario.requests);
  const allOrphanEventRecords = scenarioResults.flatMap(
    (scenario) => scenario.orphanEventRecords || [],
  );

  const apiEndpoints = groupApiEndpoints(allRequests);

  const summary = buildClassificationSummary(allRequests, apiEndpoints);
  summary.orphanEvents = allOrphanEventRecords.length;
  summary.observedNetworkRecords =
    summary.totalNetworkRequests + allOrphanEventRecords.length;

  const passedScenarios = scenarioResults.filter((scenario) => scenario.passed).length;

  const failedScenarios = scenarioResults.length - passedScenarios;

  const scenarios = scenarioResults.map((scenario) => ({
    id: scenario.id,
    name: scenario.name,
    result: scenario.result,

    failedStage: Object.entries(scenario.errors).find(([, value]) => value)?.[0] || null,

    durationMs: scenario.durationMs,
    captureScope: scenario.captureScope,
    browserSessionIsolated: scenario.browserSessionIsolated,

    networkCollection: scenario.networkCollection,
    captureDiagnostics: scenario.captureDiagnostics,

    ...scenario.networkSummary,

    errors: scenario.errors,
  }));

  return {
    reportName: "SauceDemo API Discovery Classification V2.2",

    generatedAt: new Date().toISOString(),

    target: new URL(config.baseUrl).origin,

    discoveryVersion: "2.2",

    isolationStrategy: "One fresh Chrome session per scenario",

    captureStrategy:
      "Preserve setup events, merge with action events, attribute by request start time, then close after a quiet period",

    totalScenarios: scenarioResults.length,

    passedScenarios,
    failedScenarios,

    overallResult: failedScenarios === 0 ? "PASS" : "FAIL",

    summary,
    scenarios,
    apiEndpoints,

    scenarioDetails: scenarioResults.map(({ requests, ...scenario }) => scenario),

    requests: allRequests,

    interpretation: {
      apiCoverage:
        summary.firstPartyApiRequests > 0
          ? "FIRST_PARTY_API_OBSERVED"
          : "NO_FIRST_PARTY_API_OBSERVED",

      thirdPartyTraffic:
        summary.thirdPartyApiRequests > 0
          ? "THIRD_PARTY_API_OBSERVED"
          : "NO_THIRD_PARTY_API_OBSERVED",

      orphanEvents:
        summary.orphanEvents > 0
          ? "CDP_LIFECYCLE_EVENTS_WITHOUT_REQUEST_URL"
          : "NO_ORPHAN_EVENTS",

      note: "UI workflow success and API request observation are separate measurements. Orphan lifecycle records are reported separately and excluded from logical request totals. Pending third-party requests are retained in the report and do not block the capture window after its quiet period.",
    },
  };
}

function saveReport(report) {
  const outputDirectory = path.join(
    config.paths.projectRoot,
    "reports",
    "api-discovery",
    "v2.2",
  );

  fs.mkdirSync(outputDirectory, { recursive: true });

  const jsonPath = path.join(outputDirectory, "api-discovery-v2.2.json");

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");

  const scenarioCsvPath = path.join(outputDirectory, "scenario-summary-v2.2.csv");

  const headers = [
    "ID",
    "Scenario",
    "Result",
    "FailedStage",
    "TotalRequests",
    "ObservedNetworkRecords",
    "FirstPartyRequests",
    "ThirdPartyRequests",
    "FirstPartyAPI",
    "ThirdPartyAPI",
    "InlineResources",
    "BlobResources",
    "OrphanEvents",
    "HTTP4xx5xx",
    "PendingAtCaptureEnd",
    "CollectionTimedOut",
    "SetupEventsPreserved",
    "ActionEventsCollected",
    "ExcludedSetupRequests",
    "UnknownTimestampRequests",
    "OrphanEventsInActionWindow",
    "DurationMs",
  ];

  const rows = report.scenarios.map((scenario) => [
    scenario.id,
    scenario.name,
    scenario.result,
    scenario.failedStage,
    scenario.totalNetworkRequests,
    scenario.observedNetworkRecords,
    scenario.firstPartyRequests,
    scenario.thirdPartyRequests,
    scenario.firstPartyApiRequests,
    scenario.thirdPartyApiRequests,
    scenario.inlineResourceRequests,
    scenario.blobResourceRequests,
    scenario.orphanEvents,
    scenario.http4xx5xx,
    scenario.pendingAtCaptureEnd,
    scenario.networkCollection.timedOut,
    scenario.captureDiagnostics?.setupEventsPreserved ?? 0,
    scenario.captureDiagnostics?.actionEventsCollected ?? 0,
    scenario.captureDiagnostics?.excludedSetupRequestCount ?? 0,
    scenario.captureDiagnostics?.unknownTimestampRequestCount ?? 0,
    scenario.captureDiagnostics?.orphanEventCount ?? 0,
    scenario.durationMs,
  ]);

  const escapeCsv = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

  const csv = [headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n");

  fs.writeFileSync(scenarioCsvPath, "\uFEFF" + csv, "utf8");

  return {
    jsonPath,
    scenarioCsvPath,
  };
}

// ============================================================
// MOCHA TEST SUITE
// ============================================================

describe("API Discovery Classification V2 - SauceDemo", function () {
  this.timeout(TEST_TIMEOUT_MS);

  beforeEach(function () {
    config.validateCredentials();
    config.validateCheckoutInfo();
  });

  afterEach(async function () {
    // Safety cleanup apabila browser belum tertutup.
    if (driver) {
      try {
        await driver.quit();
      } finally {
        driver = null;
        clearPageObjects();
      }
    }
  });

  it("DISC-V2.2 menjalankan 10 skenario discovery dan klasifikasi jaringan", async function () {
    const scenarios = createScenarios();
    const scenarioResults = [];

    console.log("\n================================================");

    console.log("SAUCEDEMO API DISCOVERY CLASSIFICATION V2.2");

    console.log("Isolated Chrome session per scenario");

    console.log("================================================");

    // ----------------------------------------------------
    // EXECUTE ALL SCENARIOS
    // ----------------------------------------------------

    for (const scenario of scenarios) {
      console.log(`\n[${scenario.id}] ${scenario.name}`);

      const result = await captureScenario(scenario);

      scenarioResults.push(result);

      console.table({
        Scenario: result.name,
        Result: result.result,

        TotalRequests: result.networkSummary.totalNetworkRequests,

        ObservedNetworkRecords: result.networkSummary.observedNetworkRecords,

        FirstPartyAPI: result.networkSummary.firstPartyApiRequests,

        ThirdPartyAPI: result.networkSummary.thirdPartyApiRequests,

        OrphanEvents: result.networkSummary.orphanEvents,

        ExcludedSetupRequests: result.captureDiagnostics.excludedSetupRequestCount,

        UnknownTimestampRequests: result.captureDiagnostics.unknownTimestampRequestCount,

        PendingAtCaptureEnd: result.networkCollection.pendingRequestCount,

        CollectionTimedOut: result.networkCollection.timedOut,
      });

      if (!result.passed) {
        console.error("Scenario errors:", result.errors);
      }
    }

    // ----------------------------------------------------
    // GENERATE REPORT
    // ----------------------------------------------------

    const report = buildFinalReport(scenarioResults);

    const files = saveReport(report);

    // ----------------------------------------------------
    // DISPLAY FINAL SUMMARY
    // ----------------------------------------------------

    console.log("\n=== V2.2 FINAL SUMMARY ===");

    console.table({
      TotalScenarios: report.totalScenarios,

      Passed: report.passedScenarios,

      Failed: report.failedScenarios,

      TotalNetworkRequests: report.summary.totalNetworkRequests,

      ObservedNetworkRecords: report.summary.observedNetworkRecords,

      FirstPartyRequests: report.summary.firstPartyRequests,

      ThirdPartyRequests: report.summary.thirdPartyRequests,

      InlineResources: report.summary.inlineResourceRequests,

      BlobResources: report.summary.blobResourceRequests,

      OtherSchemeRequests: report.summary.otherSchemeRequests,

      OrphanEvents: report.summary.orphanEvents,

      InvalidUrlRequests: report.summary.invalidUrlRequests,

      UnclassifiedRequests: report.summary.unclassifiedRequests,

      FirstPartyAPI: report.summary.firstPartyApiRequests,

      ThirdPartyAPI: report.summary.thirdPartyApiRequests,
    });

    // ----------------------------------------------------
    // DISPLAY ENDPOINT CLASSIFICATION
    // ----------------------------------------------------

    console.log("\n=== API ENDPOINT CLASSIFICATION ===");

    if (report.apiEndpoints.length > 0) {
      console.table(
        report.apiEndpoints.map((endpoint) => ({
          Classification: endpoint.classification,

          Method: endpoint.method,

          Origin: endpoint.origin,

          Path: endpoint.path,

          Requests: endpoint.requestCount,

          Statuses: JSON.stringify(endpoint.statusCounts),

          Pending: endpoint.pendingCount,
        })),
      );
    } else {
      console.log("Tidak ditemukan XHR/Fetch/Preflight.");
    }

    // ----------------------------------------------------
    // DISPLAY SCENARIO RESULTS
    // ----------------------------------------------------

    console.log("\n=== SCENARIO RESULTS ===");

    console.table(
      report.scenarios.map((scenario) => ({
        ID: scenario.id,
        Scenario: scenario.name,
        Result: scenario.result,
        FailedStage: scenario.failedStage,
        Requests: scenario.totalNetworkRequests,
        FirstPartyAPI: scenario.firstPartyApiRequests,
        ThirdPartyAPI: scenario.thirdPartyApiRequests,
      })),
    );

    console.log(
      "\nJSON Report:",
      path.relative(config.paths.projectRoot, files.jsonPath),
    );

    console.log(
      "CSV Report:",
      path.relative(config.paths.projectRoot, files.scenarioCsvPath),
    );

    // ----------------------------------------------------
    // FINAL ASSERTION
    // ----------------------------------------------------

    const failedScenarios = scenarioResults.filter((scenario) => !scenario.passed);

    assert.deepEqual(
      failedScenarios.map((scenario) => ({
        id: scenario.id,
        name: scenario.name,
        errors: scenario.errors,
      })),
      [],
      "Terdapat skenario discovery yang gagal. Periksa laporan JSON V2.2.",
    );

    console.log("\nDISC-V2.2: PASS");
  });
});

const fs = require("node:fs");
const path = require("node:path");

const { describe, it, beforeEach, afterEach } = require("mocha");

const { until } = require("selenium-webdriver");

const config = require("../../config/config");

const createDriver = require("../../config/driver");

const LoginPage = require("../../pages/LoginPage");

const InventoryPage = require("../../pages/InventoryPage");

const CartPage = require("../../pages/CartPage");

const { getNetworkEvents, buildNetworkRequests } = require("../../utils/networkHelper");

const {
  toSafeRequestRecord,
  groupApiEndpoints,
  buildClassificationSummary,
} = require("../../utils/requestClassifier");

const CAPTURE_OPTIONS = {
  quietMs: 500,
  maxWaitMs: 10000,
  pollIntervalMs: 100,
};

let driver;

// ==================================================
// NETWORK EVENT COLLECTION
// ==================================================

async function drainNetworkEvents() {
  await getNetworkEvents(driver);
}

async function collectNetworkEventsUntilIdle() {
  const events = [];

  const pendingRequestIds = new Set();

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
          pendingRequestIds.add(requestId);
        } else if (
          event.method === "Network.loadingFinished" ||
          event.method === "Network.loadingFailed"
        ) {
          pendingRequestIds.delete(requestId);
        }
      }
    }

    if (
      Date.now() - lastEventAt >= CAPTURE_OPTIONS.quietMs &&
      pendingRequestIds.size === 0
    ) {
      break;
    }

    await driver.sleep(CAPTURE_OPTIONS.pollIntervalMs);
  }

  return {
    events,

    pendingAtCaptureEnd: pendingRequestIds.size,

    timedOut: Date.now() - startedAt >= CAPTURE_OPTIONS.maxWaitMs,
  };
}

// ==================================================
// API DISCOVERY
// ==================================================

describe("API Discovery - SauceDemo Request Classification", function () {
  this.timeout(120000);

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

  it("classifies observed requests into first-party, third-party, and resource categories", async function () {
    const allEvents = [];

    const phaseReports = [];

    // ------------------------------------------
    // PHASE CAPTURE
    // ------------------------------------------

    async function capturePhase(name, action) {
      await drainNetworkEvents();

      const startedAt = Date.now();

      await action();

      const capture = await collectNetworkEventsUntilIdle();

      allEvents.push(...capture.events);

      phaseReports.push({
        phase: name,

        capturedEventCount: capture.events.length,

        pendingAtCaptureEnd: capture.pendingAtCaptureEnd,

        timedOut: capture.timedOut,

        actionDurationMs: Number((Date.now() - startedAt).toFixed(2)),
      });
    }

    // ------------------------------------------
    // PAGE OBJECTS
    // ------------------------------------------

    const loginPage = new LoginPage(driver);

    const inventoryPage = new InventoryPage(driver);

    const cartPage = new CartPage(driver);

    // ------------------------------------------
    // PHASE 1: OPEN LOGIN
    // ------------------------------------------

    await capturePhase("Open login page", async () => {
      await loginPage.open();

      await driver.wait(
        until.elementLocated(loginPage.loginButton),
        config.timeouts.explicit,
        "Login button was not found",
      );
    });

    // ------------------------------------------
    // PHASE 2: VALID LOGIN
    // ------------------------------------------

    await capturePhase("Valid login", async () => {
      await loginPage.login(config.credentials.username, config.credentials.password);

      await driver.wait(
        until.urlContains("/inventory.html"),
        config.timeouts.explicit,
        "Login did not navigate to inventory",
      );

      await inventoryPage.waitUntilLoaded();
    });

    // ------------------------------------------
    // PHASE 3: SORT INVENTORY
    // ------------------------------------------

    await capturePhase("Sort inventory", async () => {
      await inventoryPage.sortProducts("lohi");
    });

    // ------------------------------------------
    // PHASE 4: ADD TO CART
    // ------------------------------------------

    await capturePhase("Add product to cart", async () => {
      await inventoryPage.addProductToCart("Sauce Labs Backpack");

      await inventoryPage.waitForCartBadgeCount(1);
    });

    // ------------------------------------------
    // PHASE 5: OPEN CART
    // ------------------------------------------

    await capturePhase("Open cart", async () => {
      await cartPage.openCart();

      await cartPage.waitUntilLoaded();
    });

    // ------------------------------------------
    // BUILD REQUEST RECORDS
    // ------------------------------------------

    const rawRequests = buildNetworkRequests(allEvents);

    const baseUrl = config.baseUrl;

    const requestRecords = rawRequests.map((request) =>
      toSafeRequestRecord(request, baseUrl),
    );

    // ------------------------------------------
    // GROUP API ENDPOINTS
    // ------------------------------------------

    const apiEndpoints = groupApiEndpoints(requestRecords);

    // ------------------------------------------
    // SUMMARY
    // ------------------------------------------

    const summary = buildClassificationSummary(requestRecords, apiEndpoints);

    // ------------------------------------------
    // REPORT INTERPRETATION
    // ------------------------------------------

    const interpretation = {
      firstPartyApi:
        summary.firstPartyApiRequests > 0
          ? "First-party API traffic was observed. Inspect endpoint contracts before writing functional assertions."
          : "No first-party XHR/Fetch/Preflight request was observed in the tested flows. This does not prove that the entire application has no backend API.",

      thirdPartyApi:
        summary.thirdPartyApiRequests > 0
          ? "Third-party API traffic was observed. Do not count it as SauceDemo business API coverage."
          : "No third-party API traffic was observed in the tested flows.",

      httpErrors:
        "HTTP 4xx/5xx responses are recorded as observations. Discovery does not automatically treat them as test failures.",
    };

    // ------------------------------------------
    // FINAL REPORT
    // ------------------------------------------

    const report = {
      generatedAt: new Date().toISOString(),

      target: new URL(config.baseUrl).origin,

      discoveryScope: [
        "Open login page",
        "Valid login",
        "Sort inventory",
        "Add product to cart",
        "Open cart",
      ],

      classificationRules: {
        firstParty:
          "Request origin exactly matches the configured SAUCE_BASE_URL origin.",

        thirdParty: "Request origin differs from the configured SAUCE_BASE_URL origin.",

        apiResourceTypes: ["XHR", "Fetch", "Preflight"],

        staticResourceTypes: [
          "Script",
          "Stylesheet",
          "Image",
          "Font",
          "Media",
          "Manifest",
        ],

        queryStrings:
          "Not stored in report to avoid leaking tokens or other query values.",
      },

      summary,

      phaseReports,

      apiEndpoints,

      requests: requestRecords,

      interpretation,
    };

    // ------------------------------------------
    // SAVE JSON
    // ------------------------------------------

    const outputDirectory = path.join(
      config.paths.projectRoot,
      "reports",
      "api-discovery",
    );

    fs.mkdirSync(outputDirectory, { recursive: true });

    const outputFile = path.join(outputDirectory, "api-endpoints.json");

    fs.writeFileSync(outputFile, JSON.stringify(report, null, 2), "utf8");

    // ------------------------------------------
    // DISPLAY SUMMARY
    // ------------------------------------------

    console.log("\n=== SAUCEDEMO API DISCOVERY - CLASSIFICATION ===");

    console.table(summary);

    // ------------------------------------------
    // DISPLAY API ENDPOINTS
    // ------------------------------------------

    console.log("\n=== API ENDPOINT GROUPS ===");

    if (apiEndpoints.length === 0) {
      console.log("No XHR/Fetch/Preflight endpoints were observed.");
    } else {
      console.table(
        apiEndpoints.map((endpoint) => ({
          Classification: endpoint.classification,

          Method: endpoint.method,

          Origin: endpoint.origin,

          Path: endpoint.path,

          Type: endpoint.resourceType,

          Requests: endpoint.requestCount,

          Statuses: JSON.stringify(endpoint.statusCounts),
        })),
      );
    }

    // ------------------------------------------
    // DISPLAY CLASSIFICATION COUNTS
    // ------------------------------------------

    console.log("\n=== REQUEST CLASSIFICATION COUNTS ===");

    const classificationCounts = requestRecords.reduce((counts, item) => {
      counts[item.classification] = (counts[item.classification] || 0) + 1;

      return counts;
    }, {});

    console.table(
      Object.entries(classificationCounts).map(([classification, count]) => ({
        classification,
        count,
      })),
    );

    // ------------------------------------------
    // FINAL OUTPUT
    // ------------------------------------------

    console.log(`Report: ${path.relative(config.paths.projectRoot, outputFile)}`);

    console.log(
      "Discovery completed. Review first-party and third-party API groups separately.",
    );
  });
});

const assert = require("node:assert/strict");
const http = require("node:http");

const { after, afterEach, before, beforeEach, describe, it } = require("mocha");

const createDriver = require("../../config/driver");

const {
  getNetworkEvents,
  buildNetworkRequests,
  filterRequestsByOrigin,
} = require("../../utils/networkHelper");

const TEST_TIMEOUT_MS = 60000;

const CAPTURE_OPTIONS = {
  quietMs: 350,
  maxWaitMs: 6000,
  pollIntervalMs: 100,
};

let apiServer;
let apiOrigin;
let driver;

// ==================================================
// LOCAL API SERVER
// ==================================================

function startApiServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      response.setHeader("Cache-Control", "no-store");

      response.setHeader("Content-Type", "application/json; charset=utf-8");

      const routes = {
        "/api/health": {
          status: 200,
          body: {
            status: "ok",
            service: "net011-test-api",
          },
        },

        "/api/not-found": {
          status: 404,
          body: {
            error: "not_found",
            message: "Resource not found",
          },
        },

        "/api/server-error": {
          status: 500,
          body: {
            error: "internal_error",
            message: "Controlled server error",
          },
        },
      };

      if (request.url === "/") {
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
        });

        response.end(
          "<!doctype html><html><body>" +
            "<h1>NET-011 API Test Host</h1>" +
            "</body></html>",
        );

        return;
      }

      const route = routes[request.url];

      if (!route) {
        response.writeHead(404);
        response.end(
          JSON.stringify({
            error: "not_found",
          }),
        );

        return;
      }

      response.writeHead(route.status);
      response.end(JSON.stringify(route.body));
    });

    server.once("error", reject);

    server.listen(0, "127.0.0.1", () => {
      const address = server.address();

      resolve({
        server,
        origin: `http://127.0.0.1:${address.port}`,
      });
    });
  });
}

function closeServer(server) {
  if (!server?.listening) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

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
// BROWSER API REQUEST
// ==================================================

async function fetchJsonFromBrowser(path) {
  return driver.executeAsyncScript(function (endpoint, callback) {
    fetch(endpoint, {
      method: "GET",
      cache: "no-store",
    })
      .then(async (response) => {
        const text = await response.text();

        let body;

        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }

        callback({
          status: response.status,
          ok: response.ok,
          contentType: response.headers.get("content-type"),
          body,
        });
      })
      .catch((error) => {
        callback({
          networkError: error.message,
        });
      });
  }, path);
}

function findRequest(requests, targetUrl) {
  return requests.find((request) => request.url === targetUrl);
}

// ==================================================
// NET-011 TEST SUITE
// ==================================================

describe("NET-011 - API Response Validation", function () {
  this.timeout(TEST_TIMEOUT_MS);

  before(async function () {
    const result = await startApiServer();

    apiServer = result.server;
    apiOrigin = result.origin;
  });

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

  after(async function () {
    await closeServer(apiServer);
    apiServer = null;
  });

  it("NET-011 memvalidasi respons JSON HTTP 200, 404, dan 500", async function () {
    await driver.get(`${apiOrigin}/`);

    await driver.wait(
      () => driver.executeScript(() => document.readyState === "complete"),
      10000,
      "API test host tidak selesai dimuat",
    );

    const scenarios = [
      {
        path: "/api/health",
        expectedStatus: 200,
        expectedError: null,
      },
      {
        path: "/api/not-found",
        expectedStatus: 404,
        expectedError: "not_found",
      },
      {
        path: "/api/server-error",
        expectedStatus: 500,
        expectedError: "internal_error",
      },
    ];

    const report = [];

    for (const scenario of scenarios) {
      await drainNetworkEvents();

      const browserResult = await fetchJsonFromBrowser(scenario.path);

      const capture = await collectNetworkRequests();

      const sameOriginRequests = filterRequestsByOrigin(capture.requests, apiOrigin);

      const targetUrl = new URL(scenario.path, apiOrigin).href;

      const request = findRequest(sameOriginRequests, targetUrl);

      assert.equal(
        browserResult.networkError,
        undefined,
        `${scenario.path}: fetch mengalami network error`,
      );

      assert.equal(browserResult.status, scenario.expectedStatus);

      assert.ok(
        browserResult.contentType?.toLowerCase().includes("application/json"),
        `${scenario.path}: content type bukan application/json`,
      );

      assert.ok(request, `${scenario.path}: request tidak tertangkap oleh CDP`);

      assert.equal(Number(request.status), scenario.expectedStatus);

      assert.equal(request.finished, true);

      assert.match(request.mimeType || "", /application\/json/i);

      if (scenario.expectedError) {
        assert.equal(browserResult.body.error, scenario.expectedError);
      } else {
        assert.equal(browserResult.body.status, "ok");
      }

      report.push({
        Endpoint: scenario.path,
        BrowserStatus: browserResult.status,
        CDPStatus: request.status,
        MIMEType: request.mimeType,
        Finished: request.finished,
        BodyValidation: "PASS",
      });
    }

    console.log("\n=== NET-011 API RESPONSE REPORT ===");

    console.table(report);

    console.log(
      "Note: These are controlled local API endpoints used to validate the monitoring framework, not SauceDemo production API endpoints.",
    );

    console.log("NET-011: PASS");
  });
});

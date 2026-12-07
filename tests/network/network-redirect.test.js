const assert = require("node:assert/strict");
const http = require("node:http");
const { after, afterEach, before, beforeEach, describe, it } = require("mocha");
const { By, until } = require("selenium-webdriver");

const createDriver = require("../../config/driver");

const {
  getNetworkEvents,
  buildNetworkRequests,
  getRedirectedRequests,
} = require("../../utils/networkHelper");

const TEST_TIMEOUT_MS = 60000;

const CAPTURE_OPTIONS = {
  quietMs: 400,
  maxWaitMs: 8000,
  pollIntervalMs: 100,
};

let redirectServer;
let redirectOrigin;
let driver;

// ==================================================
// LOCAL REDIRECT SERVER
// ==================================================

function startRedirectServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const routes = {
        "/start": {
          status: 301,
          location: "/middle",
        },
        "/middle": {
          status: 302,
          location: "/final",
        },
      };

      const redirect = routes[request.url];

      if (redirect) {
        response.writeHead(redirect.status, {
          Location: redirect.location,
          "Cache-Control": "no-store",
        });

        response.end();
        return;
      }

      if (request.url === "/final") {
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });

        response.end(
          "<!doctype html><html><body>" +
            "<h1 id='redirect-result'>REDIRECT_FINAL_PAGE</h1>" +
            "</body></html>",
        );

        return;
      }

      if (request.url === "/favicon.ico") {
        response.writeHead(204);
        response.end();
        return;
      }

      response.writeHead(404, {
        "Cache-Control": "no-store",
      });

      response.end("Not found");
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
// REQUEST ANALYSIS
// ==================================================

function getStatusCode(request) {
  const value = request.networkStatusCode ?? request.status;

  const status = Number(value);

  return Number.isFinite(status) ? status : null;
}

function findRedirectDocument(requests, startUrl) {
  return requests.find(
    (request) => request.type === "Document" && request.initialUrl === startUrl,
  );
}

// ==================================================
// NET-009 TEST SUITE
// ==================================================

describe("NET-009 - Network Redirect Validation", function () {
  this.timeout(TEST_TIMEOUT_MS);

  before(async function () {
    const result = await startRedirectServer();

    redirectServer = result.server;
    redirectOrigin = result.origin;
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
    await closeServer(redirectServer);
    redirectServer = null;
  });

  it("NET-009 memvalidasi redirect chain HTTP 301 dan 302", async function () {
    const startUrl = `${redirectOrigin}/start`;

    await drainNetworkEvents();

    await driver.get(startUrl);

    await driver.wait(
      until.elementLocated(By.id("redirect-result")),
      10000,
      "Halaman akhir redirect tidak ditemukan",
    );

    const capture = await collectNetworkRequests();

    const redirectDocument = findRedirectDocument(capture.requests, startUrl);

    assert.ok(redirectDocument, "Request dokumen awal tidak ditemukan");

    assert.equal(getStatusCode(redirectDocument), 200);

    assert.equal(redirectDocument.finished, true);

    assert.equal(redirectDocument.url, `${redirectOrigin}/final`);

    const redirectStatuses = (redirectDocument.redirects || []).map((redirect) =>
      Number(redirect.status),
    );

    assert.deepEqual(
      redirectStatuses,
      [301, 302],
      "Redirect chain seharusnya berisi HTTP 301 lalu HTTP 302",
    );

    const redirectedRequests = getRedirectedRequests(capture.requests);

    assert.ok(
      redirectedRequests.some(
        (request) => request.requestId === redirectDocument.requestId,
      ),
      "Network Helper tidak mengidentifikasi redirect",
    );

    const finalText = await driver.findElement(By.id("redirect-result")).getText();

    assert.equal(finalText, "REDIRECT_FINAL_PAGE");

    console.log("\n=== NET-009 REDIRECT REPORT ===");

    console.table(
      (redirectDocument.redirects || []).map((redirect, index) => ({
        Hop: index + 1,
        Status: redirect.status,
        From: redirect.fromUrl,
        To: redirect.toUrl,
      })),
    );

    console.table({
      InitialURL: redirectDocument.initialUrl,
      FinalURL: redirectDocument.url,
      FinalStatus: getStatusCode(redirectDocument),
      RedirectHops: redirectStatuses.length,
      PendingAtCaptureEnd: capture.pendingRequestCount,
    });

    console.log("NET-009: PASS");
  });
});

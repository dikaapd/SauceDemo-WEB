const assert = require("node:assert/strict");

const { afterEach, beforeEach, describe, it } = require("mocha");

const config = require("../../config/config");
const createDriver = require("../../config/driver");

const {
  getNetworkEvents,
  buildNetworkRequests,
  filterRequestsByOrigin,
} = require("../../utils/networkHelper");

// ==================================================
// CONFIGURATION
// ==================================================

const TEST_TIMEOUT_MS = 60000;

const CAPTURE_OPTIONS = {
  quietMs: 500,
  maxWaitMs: 10000,
  pollIntervalMs: 100,
};

const SECURITY_HEADERS = [
  {
    name: "strict-transport-security",
    label: "HSTS",
    severity: "MEDIUM",
    recommendation:
      "Pertimbangkan mengaktifkan HSTS setelah memastikan seluruh domain terkait mendukung HTTPS.",
  },
  {
    name: "content-security-policy",
    label: "Content Security Policy",
    severity: "MEDIUM",
    recommendation:
      "Terapkan CSP yang membatasi sumber script, style, image, dan resource lainnya.",
  },
  {
    name: "content-security-policy-report-only",
    label: "CSP Report Only",
    severity: "INFO",
    recommendation:
      "Dapat digunakan untuk menguji kebijakan CSP sebelum diberlakukan secara enforcement.",
  },
  {
    name: "x-content-type-options",
    label: "X-Content-Type-Options",
    severity: "LOW",
    recommendation: "Gunakan nilai nosniff untuk mencegah MIME type sniffing.",
  },
  {
    name: "x-frame-options",
    label: "X-Frame-Options",
    severity: "MEDIUM",
    recommendation:
      "Gunakan DENY atau SAMEORIGIN, atau CSP frame-ancestors sebagai alternatif.",
  },
  {
    name: "referrer-policy",
    label: "Referrer-Policy",
    severity: "LOW",
    recommendation: "Pertimbangkan strict-origin-when-cross-origin atau no-referrer.",
  },
  {
    name: "permissions-policy",
    label: "Permissions-Policy",
    severity: "INFO",
    recommendation: "Batasi fitur browser yang tidak diperlukan aplikasi.",
  },
  {
    name: "cross-origin-opener-policy",
    label: "COOP",
    severity: "INFO",
    recommendation: "Evaluasi kebijakan opener isolation sesuai kebutuhan aplikasi.",
  },
  {
    name: "cross-origin-resource-policy",
    label: "CORP",
    severity: "INFO",
    recommendation:
      "Tentukan kebijakan akses resource lintas origin sesuai kebutuhan aplikasi.",
  },
  {
    name: "cross-origin-embedder-policy",
    label: "COEP",
    severity: "INFO",
    recommendation:
      "Aktifkan hanya jika seluruh resource lintas origin mendukung kebijakan tersebut.",
  },
];

let driver;

// ==================================================
// GENERAL UTILITIES
// ==================================================

function normalizeUrl(url) {
  try {
    const parsed = new URL(url);

    parsed.hash = "";

    return parsed.href;
  } catch {
    return null;
  }
}

function getResponseStatus(request) {
  const value = request.networkStatusCode ?? request.status;

  const status = Number(value);

  return Number.isFinite(status) ? status : null;
}

function normalizeHeaderValue(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item))
      .join(", ")
      .trim();
  }

  return String(value ?? "").trim();
}

// ==================================================
// HEADER COLLECTION UTILITIES
// ==================================================

function addHeaderEntries(target, source) {
  if (!source || typeof source !== "object") {
    return;
  }

  for (const [name, value] of Object.entries(source)) {
    const normalizedName = name.trim().toLowerCase();

    if (!normalizedName) {
      continue;
    }

    target.set(normalizedName, normalizeHeaderValue(value));
  }
}

function parseHeadersText(headersText) {
  const headers = new Map();

  if (typeof headersText !== "string") {
    return headers;
  }

  const lines = headersText.split(/\r?\n/);

  for (const line of lines) {
    const separatorIndex = line.indexOf(":");

    if (separatorIndex <= 0) {
      continue;
    }

    const name = line.slice(0, separatorIndex).trim().toLowerCase();

    const value = line.slice(separatorIndex + 1).trim();

    if (!name) {
      continue;
    }

    const existing = headers.get(name);

    headers.set(name, existing ? `${existing}, ${value}` : value);
  }

  return headers;
}

/**
 * Collect response headers directly from CDP events.
 *
 * Priority:
 * 1. responseReceived headers
 * 2. responseReceivedExtraInfo headers
 * 3. responseReceivedExtraInfo headersText
 *
 * ExtraInfo is merged after responseReceived because
 * it may contain additional network-level information.
 */
function extractResponseHeaders(events, requestId, fallbackHeaders) {
  const standardHeaders = new Map();
  const extraHeaders = new Map();

  let receivedStandard = false;
  let receivedExtra = false;

  for (const event of events) {
    const params = event.params || {};

    if (params.requestId !== requestId) {
      continue;
    }

    if (event.method === "Network.responseReceived") {
      addHeaderEntries(standardHeaders, params.response?.headers);

      receivedStandard = true;
    }

    if (event.method === "Network.responseReceivedExtraInfo") {
      addHeaderEntries(extraHeaders, params.headers);

      const rawHeaders = parseHeadersText(params.headersText);

      for (const [name, value] of rawHeaders) {
        extraHeaders.set(name, value);
      }

      receivedExtra = true;
    }
  }

  // Fallback to the reconstructed request data.
  const fallback = new Map();

  addHeaderEntries(fallback, fallbackHeaders);

  const mergedHeaders = new Map(fallback);

  for (const [name, value] of standardHeaders) {
    mergedHeaders.set(name, value);
  }

  for (const [name, value] of extraHeaders) {
    mergedHeaders.set(name, value);
  }

  const sources = [];

  if (fallback.size > 0) {
    sources.push("NetworkHelper fallback");
  }

  if (receivedStandard) {
    sources.push("Network.responseReceived");
  }

  if (receivedExtra) {
    sources.push("Network.responseReceivedExtraInfo");
  }

  return {
    headers: mergedHeaders,
    sources,
  };
}

// ==================================================
// NETWORK EVENT COLLECTION
// ==================================================

async function clearNetworkEvents() {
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

async function collectNetworkSnapshot() {
  const events = [];
  const pendingRequests = new Set();

  const startedAt = Date.now();
  let lastEventAt = startedAt;

  while (Date.now() - startedAt < CAPTURE_OPTIONS.maxWaitMs) {
    const batch = await getNetworkEvents(driver);

    if (batch.length > 0) {
      events.push(...batch);

      updatePendingRequests(batch, pendingRequests);

      lastEventAt = Date.now();
    }

    const isQuiet = Date.now() - lastEventAt >= CAPTURE_OPTIONS.quietMs;

    if (isQuiet && pendingRequests.size === 0) {
      break;
    }

    await driver.sleep(CAPTURE_OPTIONS.pollIntervalMs);
  }

  return {
    events,
    requests: buildNetworkRequests(events),
    pendingRequestCount: pendingRequests.size,
    collectionDurationMs: Date.now() - startedAt,
  };
}

// ==================================================
// SECURITY HEADER VALIDATION
// ==================================================

function getHeader(headers, name) {
  return headers.get(name.toLowerCase()) || null;
}

function hasValidHsts(value) {
  if (!value) {
    return false;
  }

  const match = value.match(/(?:^|;)\s*max-age\s*=\s*(\d+)/i);

  return Boolean(match && Number(match[1]) > 0);
}

function hasValidNosniff(value) {
  return Boolean(value && value.trim().toLowerCase() === "nosniff");
}

function hasValidXFrameOptions(value) {
  if (!value) {
    return false;
  }

  return value
    .split(",")
    .some((item) => ["DENY", "SAMEORIGIN"].includes(item.trim().toUpperCase()));
}

function hasCspDirective(csp, directiveName) {
  if (!csp) {
    return false;
  }

  const policies = csp.split(",");

  return policies.some((policy) => {
    const directives = policy.split(";");

    return directives.some((directive) => {
      const name = directive.trim().split(/\s+/)[0]?.toLowerCase();

      return name === directiveName.toLowerCase();
    });
  });
}

// ==================================================
// SECURITY AUDIT
// ==================================================

function evaluateSecurityHeaders(headers, isHttps) {
  const rows = [];

  for (const definition of SECURITY_HEADERS) {
    const value = getHeader(headers, definition.name);

    let status = value ? "PRESENT" : "MISSING";

    if (definition.name === "strict-transport-security") {
      if (!isHttps) {
        status = "NOT APPLICABLE";
      } else if (!value) {
        status = "MISSING";
      } else if (!hasValidHsts(value)) {
        status = "INVALID VALUE";
      }
    }

    if (
      definition.name === "x-content-type-options" &&
      value &&
      !hasValidNosniff(value)
    ) {
      status = "INVALID VALUE";
    }

    if (definition.name === "x-frame-options" && !value) {
      const csp = getHeader(headers, "content-security-policy");

      if (hasCspDirective(csp, "frame-ancestors")) {
        status = "ALTERNATIVE VIA CSP";
      }
    }

    rows.push({
      Header: definition.label,
      Name: definition.name,
      Status: status,
      Severity: definition.severity,
      Value: value || "Not observed",
      Recommendation: definition.recommendation,
    });
  }

  return rows;
}

// ==================================================
// EFFECTIVE SECURITY CONTROLS
// ==================================================

function evaluateBaselineControls(headers, isHttps) {
  const missingControls = [];

  const hsts = getHeader(headers, "strict-transport-security");

  const csp = getHeader(headers, "content-security-policy");

  const xContentTypeOptions = getHeader(headers, "x-content-type-options");

  const xFrameOptions = getHeader(headers, "x-frame-options");

  const referrerPolicy = getHeader(headers, "referrer-policy");

  const cspFrameAncestors = hasCspDirective(csp, "frame-ancestors");

  const xFrameProtection = hasValidXFrameOptions(xFrameOptions);

  const frameProtectionAvailable = cspFrameAncestors || xFrameProtection;

  if (isHttps && !hasValidHsts(hsts)) {
    missingControls.push("HSTS");
  }

  if (!csp) {
    missingControls.push("Content Security Policy");
  }

  if (!hasValidNosniff(xContentTypeOptions)) {
    missingControls.push("X-Content-Type-Options");
  }

  if (!frameProtectionAvailable) {
    missingControls.push("Frame Protection");
  }

  if (!referrerPolicy) {
    missingControls.push("Referrer-Policy");
  }

  let frameProtectionStatus = "MISSING";

  if (cspFrameAncestors && xFrameProtection) {
    frameProtectionStatus = "BOTH PRESENT";
  } else if (cspFrameAncestors) {
    frameProtectionStatus = "PROTECTED BY CSP";
  } else if (xFrameProtection) {
    frameProtectionStatus = "PROTECTED BY X-FRAME-OPTIONS";
  }

  return {
    missingControls,
    frameProtectionStatus,
    cspEnforced: Boolean(csp),
    cspReportOnly: Boolean(getHeader(headers, "content-security-policy-report-only")),
  };
}

// ==================================================
// REPORTING
// ==================================================

function displayHeaderReport(rows) {
  console.log("\n=== NET-012 SECURITY HEADER DETAILS ===");

  console.table(
    rows.map((row) => ({
      Header: row.Header,
      Status: row.Status,
      Severity: row.Severity,
      Value: row.Value,
    })),
  );

  console.log("\n=== NET-012 SECURITY RECOMMENDATIONS ===");

  for (const row of rows) {
    if (row.Status === "MISSING" || row.Status === "INVALID VALUE") {
      console.log(`\n[${row.Severity}] ${row.Header}`);

      console.log(`Recommendation: ${row.Recommendation}`);
    }
  }
}

function displayBaselineReport(baseline) {
  console.log("\n=== NET-012 EFFECTIVE SECURITY CONTROLS ===");

  console.table({
    HSTS: baseline.missingControls.includes("HSTS") ? "NEEDS REVIEW" : "AVAILABLE",

    CSP: baseline.cspEnforced ? "ENFORCED" : "NOT ENFORCED",

    CSPReportOnly: baseline.cspReportOnly ? "AVAILABLE" : "NOT AVAILABLE",

    XContentTypeOptions: baseline.missingControls.includes("X-Content-Type-Options")
      ? "NEEDS REVIEW"
      : "AVAILABLE",

    FrameProtection: baseline.frameProtectionStatus,

    ReferrerPolicy: baseline.missingControls.includes("Referrer-Policy")
      ? "NEEDS REVIEW"
      : "AVAILABLE",
  });
}

// ==================================================
// NET-012 TEST SUITE
// ==================================================

describe("NET-012 - Network Security Headers", function () {
  this.timeout(TEST_TIMEOUT_MS);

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

  it("NET-012 menangkap dan mengaudit security headers SauceDemo", async function () {
    // ------------------------------------------
    // STEP 1: OPEN WEBSITE
    // ------------------------------------------

    await clearNetworkEvents();

    const targetUrl = config.baseUrl;

    await driver.get(targetUrl);

    await driver.wait(
      () => driver.executeScript(() => document.readyState === "complete"),
      config.timeouts.explicit,
      "SauceDemo belum selesai dimuat",
    );

    // ------------------------------------------
    // STEP 2: COLLECT NETWORK EVENTS
    // ------------------------------------------

    const snapshot = await collectNetworkSnapshot();

    assert.ok(snapshot.events.length > 0, "Tidak ditemukan network events");

    // ------------------------------------------
    // STEP 3: FIND MAIN DOCUMENT
    // ------------------------------------------

    const sameOriginRequests = filterRequestsByOrigin(snapshot.requests, targetUrl);

    const expectedUrl = normalizeUrl(targetUrl);

    const documentRequest =
      sameOriginRequests.find(
        (request) =>
          request.type === "Document" &&
          normalizeUrl(request.initialUrl || request.url) === expectedUrl,
      ) || sameOriginRequests.find((request) => request.type === "Document");

    assert.ok(documentRequest, "Main document request tidak ditemukan");

    const responseStatus = getResponseStatus(documentRequest);

    assert.equal(responseStatus, 200, "Main document seharusnya mendapatkan HTTP 200");

    assert.equal(documentRequest.finished, true, "Main document belum selesai dimuat");

    // ------------------------------------------
    // STEP 4: EXTRACT RESPONSE HEADERS
    // ------------------------------------------

    const extracted = extractResponseHeaders(
      snapshot.events,
      documentRequest.requestId,
      documentRequest.responseHeaders,
    );

    const headers = extracted.headers;

    assert.ok(
      headers.size > 0,
      "Response headers tidak berhasil ditangkap. Audit dibatalkan agar tidak menghasilkan false missing.",
    );

    const isHttps = new URL(documentRequest.url || targetUrl).protocol === "https:";

    // ------------------------------------------
    // STEP 5: AUDIT SECURITY HEADERS
    // ------------------------------------------

    const auditRows = evaluateSecurityHeaders(headers, isHttps);

    const baseline = evaluateBaselineControls(headers, isHttps);

    // ------------------------------------------
    // STEP 6: CALCULATE RESULTS
    // ------------------------------------------

    const presentCount = auditRows.filter(
      (row) => row.Status === "PRESENT" || row.Status === "ALTERNATIVE VIA CSP",
    ).length;

    const missingCount = auditRows.filter(
      (row) => row.Status === "MISSING" || row.Status === "INVALID VALUE",
    ).length;

    const optionalMissing = auditRows.filter(
      (row) => row.Severity === "INFO" && row.Status === "MISSING",
    ).length;

    const assessmentStatus =
      baseline.missingControls.length > 0 ? "NEEDS REVIEW" : "BASELINE CONTROLS PRESENT";

    // ------------------------------------------
    // STEP 7: DISPLAY REPORT
    // ------------------------------------------

    console.log("\n==============================================");

    console.log("NET-012: NETWORK SECURITY HEADERS AUDIT");

    console.log("==============================================");

    console.table({
      Website: documentRequest.url,
      HTTPStatus: responseStatus,
      RequestMethod: documentRequest.method,
      HTTPS: isHttps,
      ResponseHeaderCount: headers.size,
      HeaderSources: extracted.sources.join(" + "),
      PendingRequests: snapshot.pendingRequestCount,
      CollectionDurationMs: snapshot.collectionDurationMs,
    });

    displayHeaderReport(auditRows);

    displayBaselineReport(baseline);

    // ------------------------------------------
    // STEP 8: FINAL SUMMARY
    // ------------------------------------------

    console.log("\n=== NET-012 FINAL SUMMARY ===");

    console.table({
      ExecutionStatus: "PASS",
      SecurityAssessment: assessmentStatus,
      SecurityHeadersChecked: auditRows.length,
      SecurityHeadersPresent: presentCount,
      SecurityHeadersMissing: missingCount,
      OptionalHeadersMissing: optionalMissing,
      BaselineControlsNeedingReview: baseline.missingControls.length,
      FrameProtection: baseline.frameProtectionStatus,
    });

    if (baseline.missingControls.length > 0) {
      console.log("\n=== BASELINE CONTROLS NEEDING REVIEW ===");

      baseline.missingControls.forEach((control, index) => {
        console.log(`${index + 1}. ${control}`);
      });
    }

    console.log("\nNET-012 EXECUTION: PASS");

    console.log(`NET-012 SECURITY ASSESSMENT: ${assessmentStatus}`);

    console.log(
      "\nNote: Missing headers are security assessment findings, not automatic proof of exploitable vulnerabilities.",
    );

    // ------------------------------------------
    // STEP 9: ASSERT EXECUTION
    // ------------------------------------------

    assert.equal(
      auditRows.length,
      SECURITY_HEADERS.length,
      "Jumlah security headers yang diperiksa tidak sesuai",
    );

    assert.ok(headers.size > 0, "Header collection tidak valid");

    console.log("\nNET-012: PASS");
  });
});

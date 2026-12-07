const logging = require("selenium-webdriver/lib/logging");

// ============================================================
// CONFIGURATION
// ============================================================

const NETWORK_METHOD_PREFIX = "Network.";

const HTTP_STATUS = {
  SUCCESS_MIN: 200,
  SUCCESS_MAX: 299,
  REDIRECT_MIN: 300,
  REDIRECT_MAX: 399,
  ERROR_MIN: 400,
  ERROR_MAX: 599,
};

// ============================================================
// GENERAL UTILITIES
// ============================================================

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

function roundDuration(value) {
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }

  return Number(value.toFixed(2));
}

function getStatusCode(request) {
  return toFiniteNumber(request?.networkStatusCode) ?? toFiniteNumber(request?.status);
}

function getEventClock(event) {
  return {
    cdpTimestamp: toFiniteNumber(event?.cdpTimestamp ?? event?.params?.timestamp),

    logTimestamp: toFiniteNumber(event?.logTimestamp ?? event?.timestamp),
  };
}

function calculateDuration(startEvent, endEvent) {
  if (!startEvent || !endEvent) {
    return null;
  }

  const start = getEventClock(startEvent);
  const end = getEventClock(endEvent);

  if (start.cdpTimestamp !== null && end.cdpTimestamp !== null) {
    return roundDuration((end.cdpTimestamp - start.cdpTimestamp) * 1000);
  }

  if (start.logTimestamp !== null && end.logTimestamp !== null) {
    return roundDuration(end.logTimestamp - start.logTimestamp);
  }

  return null;
}

// ============================================================
// PERFORMANCE LOG PARSING
// ============================================================

function parsePerformanceLogEntries(entries) {
  if (!Array.isArray(entries)) {
    throw new TypeError("Performance log entries must be an array.");
  }

  const events = [];

  const diagnostics = {
    totalEntries: entries.length,
    parsedEntries: 0,
    networkEvents: 0,
    ignoredEntries: 0,
    malformedEntries: 0,
  };

  for (const entry of entries) {
    let payload;

    try {
      payload = JSON.parse(entry.message);
    } catch {
      diagnostics.malformedEntries++;
      continue;
    }

    const message = payload?.message;

    if (!message || typeof message.method !== "string") {
      diagnostics.ignoredEntries++;
      continue;
    }

    const params =
      message.params && typeof message.params === "object" ? message.params : {};

    const event = {
      method: message.method,
      params,

      timestamp: toFiniteNumber(entry.timestamp),

      cdpTimestamp: toFiniteNumber(params.timestamp),

      logTimestamp: toFiniteNumber(entry.timestamp),

      targetId: payload.webview || null,

      sessionId: payload.sessionId || null,
    };

    events.push(event);

    diagnostics.parsedEntries++;

    if (message.method.startsWith(NETWORK_METHOD_PREFIX)) {
      diagnostics.networkEvents++;
    }
  }

  return {
    events,
    diagnostics,
  };
}

// ============================================================
// PERFORMANCE EVENT COLLECTION
// ============================================================

async function getPerformanceEventsWithDiagnostics(driver) {
  const entries = await driver.manage().logs().get(logging.Type.PERFORMANCE);

  return parsePerformanceLogEntries(entries);
}

async function getPerformanceEvents(driver) {
  const result = await getPerformanceEventsWithDiagnostics(driver);

  if (result.diagnostics.malformedEntries > 0) {
    console.warn(
      `[NetworkHelper] ${result.diagnostics.malformedEntries} malformed performance log entries ignored.`,
    );
  }

  return result.events;
}

// ============================================================
// NETWORK EVENT COLLECTION
// ============================================================

function filterNetworkEvents(events) {
  return events.filter(
    (event) =>
      typeof event.method === "string" && event.method.startsWith(NETWORK_METHOD_PREFIX),
  );
}

async function getNetworkEventsWithDiagnostics(driver) {
  const result = await getPerformanceEventsWithDiagnostics(driver);

  const events = filterNetworkEvents(result.events);

  return {
    events,

    diagnostics: {
      ...result.diagnostics,
      networkEvents: events.length,
    },
  };
}

// Backward-compatible function.
// Existing tests can continue using getNetworkEvents(driver).

async function getNetworkEvents(driver) {
  const result = await getNetworkEventsWithDiagnostics(driver);

  if (result.diagnostics.malformedEntries > 0) {
    console.warn(
      `[NetworkHelper] ${result.diagnostics.malformedEntries} malformed performance log entries ignored.`,
    );
  }

  return result.events;
}

// ============================================================
// REQUEST STATE
// ============================================================

function createRequestState(requestId, event) {
  const clock = getEventClock(event);

  const wallTime = toFiniteNumber(event?.params?.wallTime);

  return {
    requestId,

    targetId: event?.targetId || null,

    // First observed event.
    firstObservedAtCdp: clock.cdpTimestamp,
    firstObservedAtLog: clock.logTimestamp,
    firstObservedAtWallTime: wallTime,

    // Last observed event.
    lastObservedAtCdp: clock.cdpTimestamp,
    lastObservedAtLog: clock.logTimestamp,
    lastObservedAtWallTime: wallTime,

    // Request information.
    url: null,
    initialUrl: null,
    method: null,
    type: null,

    // Request start timestamps.
    startedAt: null,
    startedAtCdp: null,
    startedAtLog: null,
    startedAtWallTime: null,

    lastHopStartedAtCdp: null,
    lastHopStartedAtLog: null,

    // Request completion timestamps.
    finishedAt: null,
    finishedAtCdp: null,

    failedAt: null,
    failedAtCdp: null,

    durationMs: null,
    lastHopDurationMs: null,

    // Response information.
    status: null,
    statusText: null,
    networkStatusCode: null,

    mimeType: null,
    protocol: null,
    remoteIPAddress: null,

    requestHeaders: null,
    responseHeaders: null,

    encodedDataLength: null,

    // Cache information.
    servedFromCache: false,
    fromDiskCache: false,
    fromServiceWorker: false,

    // Request state.
    finished: false,
    failed: false,
    canceled: false,

    errorText: null,
    blockedReason: null,
    corsErrorStatus: null,

    initiator: null,

    // Redirect information.
    redirects: [],

    started: false,
  };
}

function getOrCreateRequest(requests, requestId, event) {
  if (!requests.has(requestId)) {
    requests.set(requestId, createRequestState(requestId, event));
  }

  return requests.get(requestId);
}

// ============================================================
// REQUEST TIMING
// ============================================================

function initializeRequestTiming(request, event) {
  const clock = getEventClock(event);

  if (!request.started) {
    request.started = true;

    request.startedAtCdp = clock.cdpTimestamp;
    request.startedAtLog = clock.logTimestamp;

    request.startedAtWallTime = toFiniteNumber(event?.params?.wallTime);

    request.startedAt = clock.logTimestamp;
  }

  request.lastHopStartedAtCdp = clock.cdpTimestamp;

  request.lastHopStartedAtLog = clock.logTimestamp;
}

function getRequestStartClock(request) {
  return {
    cdpTimestamp: request.startedAtCdp,
    logTimestamp: request.startedAtLog,
  };
}

function getRequestLastHopClock(request) {
  return {
    cdpTimestamp: request.lastHopStartedAtCdp,
    logTimestamp: request.lastHopStartedAtLog,
  };
}

function calculateTotalRequestDuration(request, finishEvent) {
  return calculateDuration(getRequestStartClock(request), finishEvent);
}

function calculateLastHopDuration(request, finishEvent) {
  return calculateDuration(getRequestLastHopClock(request), finishEvent);
}

// ============================================================
// REDIRECT HANDLING
// ============================================================

function createRedirectRecord(request, redirectResponse, nextRequest, event) {
  const response = redirectResponse || {};

  const clock = getEventClock(event);

  return {
    url: response.url || request.url || null,

    fromUrl: request.url || response.url || null,

    toUrl: nextRequest?.url || null,

    method: request.method || null,

    status: toFiniteNumber(response.status),

    statusText: response.statusText || null,

    protocol: response.protocol || null,

    mimeType: response.mimeType || null,

    remoteIPAddress: response.remoteIPAddress || null,

    responseHeaders: response.headers || null,

    timestamp: clock.cdpTimestamp,

    logTimestamp: clock.logTimestamp,

    durationMs: calculateLastHopDuration(request, event),
  };
}

function handleRedirect(request, redirectResponse, nextRequest, event) {
  const redirect = createRedirectRecord(request, redirectResponse, nextRequest, event);

  request.redirects.push(redirect);

  // Reset final response information.
  // Previous response is retained in redirects.

  request.status = null;
  request.statusText = null;
  request.mimeType = null;
  request.protocol = null;
  request.remoteIPAddress = null;
  request.responseHeaders = null;

  request.finished = false;
  request.failed = false;
  request.canceled = false;

  request.durationMs = null;
  request.lastHopDurationMs = null;
}

// ============================================================
// REQUEST EVENT HANDLERS
// ============================================================

function handleRequestWillBeSent(request, params, event) {
  const requestData = params.request || {};

  if (params.redirectResponse) {
    handleRedirect(request, params.redirectResponse, requestData, event);
  }

  const requestUrl = requestData.url || null;

  if (!request.initialUrl && requestUrl) {
    request.initialUrl = requestUrl;
  }

  request.url = requestUrl || request.url;

  request.method = requestData.method || request.method;

  request.type = params.type || request.type;

  request.initiator = params.initiator || request.initiator;

  initializeRequestTiming(request, event);
}

function handleResponseReceived(request, params) {
  const response = params.response || {};

  request.status = toFiniteNumber(response.status);

  request.statusText = response.statusText || null;

  request.mimeType = response.mimeType || null;

  request.responseHeaders = response.headers || null;

  request.protocol = response.protocol || null;

  request.remoteIPAddress = response.remoteIPAddress || null;

  request.fromDiskCache = response.fromDiskCache === true;

  request.fromServiceWorker = response.fromServiceWorker === true;

  request.hasExtraInfo = params.hasExtraInfo === true;
}

function handleRequestExtraInfo(request, params) {
  request.requestHeaders = params.headers || request.requestHeaders;
}

function handleResponseExtraInfo(request, params) {
  request.networkStatusCode = toFiniteNumber(params.statusCode);

  request.responseHeaders = params.headers || request.responseHeaders;
}

function handleLoadingFinished(request, params, event) {
  const clock = getEventClock(event);

  request.finished = true;
  request.failed = false;
  request.canceled = false;

  request.finishedAt = clock.logTimestamp;

  request.finishedAtCdp = clock.cdpTimestamp;

  request.encodedDataLength = toFiniteNumber(params.encodedDataLength);

  request.durationMs = calculateTotalRequestDuration(request, event);

  request.lastHopDurationMs = calculateLastHopDuration(request, event);
}

function handleLoadingFailed(request, params, event) {
  const clock = getEventClock(event);

  request.finished = false;
  request.failed = true;

  request.canceled = params.canceled === true;

  request.failedAt = clock.logTimestamp;

  request.failedAtCdp = clock.cdpTimestamp;

  request.errorText = params.errorText || null;

  request.blockedReason = params.blockedReason || null;

  request.corsErrorStatus = params.corsErrorStatus || null;

  request.durationMs = calculateTotalRequestDuration(request, event);

  request.lastHopDurationMs = calculateLastHopDuration(request, event);
}

// ============================================================
// BUILD NETWORK REQUESTS
// ============================================================

function buildNetworkRequests(events) {
  if (!Array.isArray(events)) {
    throw new TypeError("Network events must be an array.");
  }

  const requests = new Map();

  for (const event of events) {
    if (!event || typeof event.method !== "string") {
      continue;
    }

    const params = event.params || {};

    const requestId = params.requestId;

    if (!requestId) {
      continue;
    }

    if (!event.method.startsWith(NETWORK_METHOD_PREFIX)) {
      continue;
    }

    const request = getOrCreateRequest(requests, requestId, event);

    const eventClock = getEventClock(event);

    const eventWallTime = toFiniteNumber(params.wallTime);

    // Preserve the first observed event timestamps.

    if (request.firstObservedAtCdp === null && eventClock.cdpTimestamp !== null) {
      request.firstObservedAtCdp = eventClock.cdpTimestamp;
    }

    if (request.firstObservedAtLog === null && eventClock.logTimestamp !== null) {
      request.firstObservedAtLog = eventClock.logTimestamp;
    }

    if (request.firstObservedAtWallTime === null && eventWallTime !== null) {
      request.firstObservedAtWallTime = eventWallTime;
    }

    request.lastObservedAtCdp = eventClock.cdpTimestamp;

    request.lastObservedAtLog = eventClock.logTimestamp;

    request.lastObservedAtWallTime = eventWallTime;

    // Process individual CDP events.

    switch (event.method) {
      case "Network.requestWillBeSent":
        handleRequestWillBeSent(request, params, event);
        break;

      case "Network.requestWillBeSentExtraInfo":
        handleRequestExtraInfo(request, params);
        break;

      case "Network.responseReceived":
        handleResponseReceived(request, params);
        break;

      case "Network.responseReceivedExtraInfo":
        handleResponseExtraInfo(request, params);
        break;

      case "Network.requestServedFromCache":
        request.servedFromCache = true;
        break;

      case "Network.loadingFinished":
        handleLoadingFinished(request, params, event);
        break;

      case "Network.loadingFailed":
        handleLoadingFailed(request, params, event);
        break;

      default:
        break;
    }
  }

  return Array.from(requests.values());
}

// ============================================================
// REQUEST FILTERS
// ============================================================

function getRequestUrls(request) {
  const urls = [request.initialUrl, request.url];

  for (const redirect of request.redirects || []) {
    urls.push(redirect.url, redirect.fromUrl, redirect.toUrl);
  }

  return urls.filter((url) => typeof url === "string" && url.length > 0);
}

function filterRequestsByOrigin(requests, baseUrl) {
  if (!Array.isArray(requests)) {
    throw new TypeError("Requests must be an array.");
  }

  const expectedOrigin = new URL(baseUrl).origin;

  return requests.filter((request) =>
    getRequestUrls(request).some((url) => {
      try {
        return new URL(url).origin === expectedOrigin;
      } catch {
        return false;
      }
    }),
  );
}

function getHttpErrorRequests(requests) {
  return requests.filter((request) => {
    const status = getStatusCode(request);

    return (
      status !== null &&
      status >= HTTP_STATUS.ERROR_MIN &&
      status <= HTTP_STATUS.ERROR_MAX
    );
  });
}

function getFailedRequests(requests, { includeCanceled = false } = {}) {
  return requests.filter(
    (request) =>
      request.failed === true && (includeCanceled || request.canceled !== true),
  );
}

function getCanceledRequests(requests) {
  return requests.filter((request) => request.canceled === true);
}

function getIncompleteRequests(requests) {
  return requests.filter(
    (request) =>
      request.failed !== true &&
      request.canceled !== true &&
      (getStatusCode(request) === null || request.finished !== true),
  );
}

function getSuccessfulRequests(requests) {
  return requests.filter((request) => {
    const status = getStatusCode(request);

    return (
      status !== null &&
      status >= HTTP_STATUS.SUCCESS_MIN &&
      status <= HTTP_STATUS.SUCCESS_MAX
    );
  });
}

function getRedirectResponses(requests) {
  return requests.filter((request) => {
    const status = getStatusCode(request);

    return (
      status !== null &&
      status >= HTTP_STATUS.REDIRECT_MIN &&
      status <= HTTP_STATUS.REDIRECT_MAX
    );
  });
}

function getRedirectedRequests(requests) {
  return requests.filter(
    (request) => Array.isArray(request.redirects) && request.redirects.length > 0,
  );
}

// ============================================================
// NETWORK SUMMARY
// ============================================================

function getNetworkSummary(requests) {
  if (!Array.isArray(requests)) {
    throw new TypeError("Requests must be an array.");
  }

  const requestsByType = requests.reduce((summary, request) => {
    const type = request.type || "Other";

    summary[type] = (summary[type] || 0) + 1;

    return summary;
  }, {});

  const incompleteRequests = getIncompleteRequests(requests);

  const redirectedRequests = getRedirectedRequests(requests);

  const redirectHopCount = redirectedRequests.reduce(
    (total, request) => total + request.redirects.length,
    0,
  );

  return {
    totalRequests: requests.length,

    requestsByType,

    successfulResponses: getSuccessfulRequests(requests).length,

    redirectResponses: getRedirectResponses(requests).length,

    httpErrors: getHttpErrorRequests(requests).length,

    failedRequests: getFailedRequests(requests).length,

    canceledRequests: getCanceledRequests(requests).length,

    incompleteRequests: incompleteRequests.length,

    unfinishedRequests: incompleteRequests.length,

    redirectedRequests: redirectedRequests.length,

    redirectHopCount,
  };
}

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
  // Performance log parsing.
  parsePerformanceLogEntries,

  getPerformanceEvents,

  getPerformanceEventsWithDiagnostics,

  // Network event collection.
  getNetworkEvents,

  getNetworkEventsWithDiagnostics,

  // Request reconstruction.
  calculateDuration,

  buildNetworkRequests,

  // Request filters.
  filterRequestsByOrigin,

  getHttpErrorRequests,

  getFailedRequests,

  getCanceledRequests,

  getIncompleteRequests,

  getSuccessfulRequests,

  getRedirectResponses,

  getRedirectedRequests,

  // Network summary.
  getNetworkSummary,
};

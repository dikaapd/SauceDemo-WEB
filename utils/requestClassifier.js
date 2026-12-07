const API_RESOURCE_TYPES = new Set(["XHR", "Fetch", "Preflight"]);

const STATIC_RESOURCE_TYPES = new Set([
  "Script",
  "Stylesheet",
  "Image",
  "Font",
  "Media",
  "Manifest",
]);

const HTTP_PROTOCOLS = new Set(["http:", "https:"]);

function parseUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
    return null;
  }

  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

function getResourceCategory(resourceType) {
  if (API_RESOURCE_TYPES.has(resourceType)) return "API";
  if (resourceType === "Document") return "DOCUMENT";

  if (STATIC_RESOURCE_TYPES.has(resourceType)) {
    return "STATIC_RESOURCE";
  }

  return "OTHER_RESOURCE";
}

function getHttpOwner(origin, expectedOrigin) {
  return origin === expectedOrigin ? "FIRST_PARTY" : "THIRD_PARTY";
}

function classifyRequest(request, baseUrl) {
  const expectedOrigin = new URL(baseUrl).origin;
  const rawUrl = request?.url || request?.initialUrl || null;
  const resourceType = request?.type || "Other";
  const resourceCategory = getResourceCategory(resourceType);

  // Event CDP tanpa URL yang dapat direkonstruksi.
  if (!rawUrl) {
    return {
      owner: "UNKNOWN",
      resourceCategory: "ORPHAN_EVENT",
      classification: "ORPHAN_EVENT",
      origin: null,
      path: null,
      scheme: null,
      urlKind: "MISSING_URL",
      resourceType,
      mimeType: request?.mimeType || null,
    };
  }

  const parsedUrl = parseUrl(rawUrl);

  if (!parsedUrl) {
    return {
      owner: "UNKNOWN",
      resourceCategory: "INVALID_URL_RESOURCE",
      classification: "INVALID_URL_RESOURCE",
      origin: null,
      path: null,
      scheme: null,
      urlKind: "MALFORMED_URL",
      resourceType,
      mimeType: request?.mimeType || null,
    };
  }

  const scheme = parsedUrl.protocol.toLowerCase();

  // Data URL adalah resource inline, bukan third-party request.
  if (scheme === "data:") {
    const commaIndex = rawUrl.indexOf(",");
    const metadata = rawUrl.slice(5, commaIndex >= 0 ? commaIndex : rawUrl.length);

    const mimeType = metadata.split(";")[0] || "text/plain";

    return {
      owner: "INLINE",
      resourceCategory: "INLINE_RESOURCE",
      classification: "INLINE_RESOURCE",
      origin: null,
      path: null,
      scheme: "data",
      urlKind: "DATA_URL",
      resourceType,
      mimeType,
    };
  }

  // Blob URL: identifikasi origin pembuat jika tersedia.
  if (scheme === "blob:") {
    const embeddedUrl = parseUrl(parsedUrl.href.slice(5));

    if (embeddedUrl && HTTP_PROTOCOLS.has(embeddedUrl.protocol.toLowerCase())) {
      const embeddedOwner = getHttpOwner(embeddedUrl.origin, expectedOrigin);

      return {
        owner: "BLOB",
        embeddedOwner,
        resourceCategory: "BLOB_RESOURCE",
        classification: `${embeddedOwner}_BLOB_RESOURCE`,
        origin: embeddedUrl.origin,
        path: embeddedUrl.pathname,
        scheme: "blob",
        urlKind: "BLOB_URL",
        resourceType,
        mimeType: request?.mimeType || null,
      };
    }

    return {
      owner: "BLOB",
      embeddedOwner: null,
      resourceCategory: "BLOB_RESOURCE",
      classification: "BLOB_RESOURCE",
      origin: null,
      path: null,
      scheme: "blob",
      urlKind: "BLOB_URL",
      resourceType,
      mimeType: request?.mimeType || null,
    };
  }

  // Hanya HTTP/HTTPS yang diklasifikasikan sebagai first/third-party.
  if (HTTP_PROTOCOLS.has(scheme)) {
    const owner = getHttpOwner(parsedUrl.origin, expectedOrigin);

    return {
      owner,
      resourceCategory,
      classification: `${owner}_${resourceCategory}`,
      origin: parsedUrl.origin,
      path: parsedUrl.pathname,
      scheme: scheme.slice(0, -1),
      urlKind: "HTTP_URL",
      resourceType,
      mimeType: request?.mimeType || null,
    };
  }

  // Skema selain HTTP, HTTPS, data, dan blob.
  return {
    owner: "OTHER",
    resourceCategory: "OTHER_SCHEME_RESOURCE",
    classification: "OTHER_SCHEME_RESOURCE",
    origin: null,
    path: null,
    scheme: scheme.replace(/:$/, ""),
    urlKind: "OTHER_SCHEME_URL",
    resourceType,
    mimeType: request?.mimeType || null,
  };
}

function getResponseStatus(request) {
  const rawStatus = request?.networkStatusCode ?? request?.status;

  if (rawStatus === null || rawStatus === undefined || rawStatus === "") {
    return null;
  }

  const status = Number(rawStatus);

  return Number.isFinite(status) ? status : null;
}

function toSafeRequestRecord(request, baseUrl) {
  const classification = classifyRequest(request, baseUrl);

  return {
    method: request?.method || "UNKNOWN",
    origin: classification.origin,
    path: classification.path,
    scheme: classification.scheme,
    urlKind: classification.urlKind,
    resourceType: classification.resourceType,
    resourceCategory: classification.resourceCategory,
    owner: classification.owner,
    embeddedOwner: classification.embeddedOwner || null,
    classification: classification.classification,
    mimeType: classification.mimeType,
    status: getResponseStatus(request),

    durationMs:
      request?.durationMs !== null &&
      request?.durationMs !== undefined &&
      Number.isFinite(Number(request.durationMs))
        ? Number(request.durationMs)
        : null,

    finished: request?.finished === true,
    failed: request?.failed === true,
    canceled: request?.canceled === true,

    redirectCount: Array.isArray(request?.redirects) ? request.redirects.length : 0,
  };
}

function groupApiEndpoints(requestRecords) {
  const groups = new Map();

  for (const request of requestRecords) {
    if (
      request.resourceCategory !== "API" ||
      !["FIRST_PARTY", "THIRD_PARTY"].includes(request.owner) ||
      !request.origin ||
      !request.path
    ) {
      continue;
    }

    const key = [
      request.classification,
      request.method,
      request.origin,
      request.path,
      request.resourceType,
    ].join("|");

    if (!groups.has(key)) {
      groups.set(key, {
        classification: request.classification,
        owner: request.owner,
        method: request.method,
        origin: request.origin,
        path: request.path,
        resourceType: request.resourceType,
        requestCount: 0,
        statusCounts: {},
        failedCount: 0,
        canceledCount: 0,
        pendingCount: 0,
      });
    }

    const group = groups.get(key);

    group.requestCount++;

    const statusKey = request.status === null ? "NO_RESPONSE" : String(request.status);

    group.statusCounts[statusKey] = (group.statusCounts[statusKey] || 0) + 1;

    if (request.failed) group.failedCount++;
    if (request.canceled) group.canceledCount++;

    if (request.status === null && !request.finished && !request.failed) {
      group.pendingCount++;
    }
  }

  return [...groups.values()].sort((a, b) =>
    [a.classification, a.method, a.origin, a.path]
      .join(" ")
      .localeCompare([b.classification, b.method, b.origin, b.path].join(" ")),
  );
}

function buildClassificationSummary(requestRecords, apiEndpoints) {
  const count = (predicate) => requestRecords.filter(predicate).length;

  const firstPartyRequests = count((item) => item.owner === "FIRST_PARTY");

  const thirdPartyRequests = count((item) => item.owner === "THIRD_PARTY");

  const inlineResourceRequests = count((item) => item.owner === "INLINE");

  const blobResourceRequests = count((item) => item.owner === "BLOB");

  const otherSchemeRequests = count((item) => item.owner === "OTHER");

  const orphanEvents = count((item) => item.resourceCategory === "ORPHAN_EVENT");

  const invalidUrlRequests = count(
    (item) => item.resourceCategory === "INVALID_URL_RESOURCE",
  );

  // Setiap record hanya masuk satu kelompok utama.
  const classifiedRequests =
    firstPartyRequests +
    thirdPartyRequests +
    inlineResourceRequests +
    blobResourceRequests +
    otherSchemeRequests +
    orphanEvents +
    invalidUrlRequests;

  return {
    totalNetworkRequests: requestRecords.length,

    firstPartyRequests,
    thirdPartyRequests,

    inlineResourceRequests,
    blobResourceRequests,

    firstPartyBlobResources: count(
      (item) => item.owner === "BLOB" && item.embeddedOwner === "FIRST_PARTY",
    ),

    thirdPartyBlobResources: count(
      (item) => item.owner === "BLOB" && item.embeddedOwner === "THIRD_PARTY",
    ),

    otherSchemeRequests,
    orphanEvents,
    invalidUrlRequests,

    unknownOriginRequests: orphanEvents + invalidUrlRequests,

    classifiedRequests,

    unclassifiedRequests: requestRecords.length - classifiedRequests,

    firstPartyApiRequests: count(
      (item) => item.owner === "FIRST_PARTY" && item.resourceCategory === "API",
    ),

    thirdPartyApiRequests: count(
      (item) => item.owner === "THIRD_PARTY" && item.resourceCategory === "API",
    ),

    firstPartyStaticResources: count(
      (item) =>
        item.owner === "FIRST_PARTY" && item.resourceCategory === "STATIC_RESOURCE",
    ),

    thirdPartyStaticResources: count(
      (item) =>
        item.owner === "THIRD_PARTY" && item.resourceCategory === "STATIC_RESOURCE",
    ),

    firstPartyDocumentRequests: count(
      (item) => item.owner === "FIRST_PARTY" && item.resourceCategory === "DOCUMENT",
    ),

    thirdPartyDocumentRequests: count(
      (item) => item.owner === "THIRD_PARTY" && item.resourceCategory === "DOCUMENT",
    ),

    otherHttpResourceRequests: count(
      (item) =>
        ["FIRST_PARTY", "THIRD_PARTY"].includes(item.owner) &&
        item.resourceCategory === "OTHER_RESOURCE",
    ),

    uniqueFirstPartyApiEndpoints: apiEndpoints.filter(
      (item) => item.owner === "FIRST_PARTY",
    ).length,

    uniqueThirdPartyApiEndpoints: apiEndpoints.filter(
      (item) => item.owner === "THIRD_PARTY",
    ).length,
  };
}

module.exports = {
  API_RESOURCE_TYPES,
  STATIC_RESOURCE_TYPES,
  getResourceCategory,
  classifyRequest,
  getResponseStatus,
  toSafeRequestRecord,
  groupApiEndpoints,
  buildClassificationSummary,
};

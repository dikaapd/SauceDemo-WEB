const assert = require("node:assert/strict");
const { describe, it } = require("mocha");

const {
  classifyRequest,
  toSafeRequestRecord,
  groupApiEndpoints,
  buildClassificationSummary,
} = require("../../utils/requestClassifier");

const BASE_URL = "https://www.saucedemo.com/";

describe("API Discovery - Request Classification", function () {
  it("classifies SauceDemo XHR as first-party API", function () {
    const result = classifyRequest(
      {
        url: "https://www.saucedemo.com/api/example",
        type: "XHR",
      },
      BASE_URL,
    );

    assert.equal(result.owner, "FIRST_PARTY");
    assert.equal(result.resourceCategory, "API");
    assert.equal(result.classification, "FIRST_PARTY_API");
  });

  it("classifies Backtrace Fetch as third-party API", function () {
    const result = classifyRequest(
      {
        url: "https://events.backtrace.io/api/summed-events/submit?token=secret",
        type: "Fetch",
      },
      BASE_URL,
    );

    assert.equal(result.owner, "THIRD_PARTY");
    assert.equal(result.resourceCategory, "API");
    assert.equal(result.classification, "THIRD_PARTY_API");
    assert.equal(result.path, "/api/summed-events/submit");
  });

  it("classifies JavaScript as a first-party static resource", function () {
    const result = classifyRequest(
      {
        url: "https://www.saucedemo.com/static/js/main.js",
        type: "Script",
      },
      BASE_URL,
    );

    assert.equal(result.classification, "FIRST_PARTY_STATIC_RESOURCE");
  });

  it("does not retain query-string values or credentials", function () {
    const result = toSafeRequestRecord(
      {
        method: "POST",
        url: "https://events.backtrace.io/api/unique-events/submit?token=secret-value",
        type: "Fetch",
        status: 401,
        finished: true,
      },
      BASE_URL,
    );

    assert.equal(result.path, "/api/unique-events/submit");
    assert.equal(result.status, 401);
    assert.equal(result.finished, true);

    assert.equal(JSON.stringify(result).includes("secret-value"), false);
  });

  it("groups API requests by endpoint without query-string duplication", function () {
    const records = [
      toSafeRequestRecord(
        {
          method: "POST",
          url: "https://events.backtrace.io/api/events?token=a",
          type: "Fetch",
          status: 401,
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          method: "POST",
          url: "https://events.backtrace.io/api/events?token=b",
          type: "Fetch",
          status: 401,
          finished: true,
        },
        BASE_URL,
      ),
    ];

    const groups = groupApiEndpoints(records);

    assert.equal(groups.length, 1);
    assert.equal(groups[0].requestCount, 2);

    assert.deepEqual(groups[0].statusCounts, { 401: 2 });

    assert.equal(groups[0].classification, "THIRD_PARTY_API");
  });

  it("summarizes first-party and third-party API traffic", function () {
    const records = [
      toSafeRequestRecord(
        {
          method: "GET",
          url: "https://www.saucedemo.com/api/example",
          type: "XHR",
          status: 200,
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          method: "POST",
          url: "https://events.backtrace.io/api/events",
          type: "Fetch",
          status: 401,
          finished: true,
        },
        BASE_URL,
      ),
    ];

    const endpoints = groupApiEndpoints(records);

    const summary = buildClassificationSummary(records, endpoints);

    assert.equal(summary.firstPartyApiRequests, 1);
    assert.equal(summary.thirdPartyApiRequests, 1);
    assert.equal(summary.uniqueFirstPartyApiEndpoints, 1);
    assert.equal(summary.uniqueThirdPartyApiEndpoints, 1);
    assert.equal(summary.classifiedRequests, 2);
    assert.equal(summary.unclassifiedRequests, 0);
  });

  it("classifies data URLs as inline resources, not third-party requests", function () {
    const result = toSafeRequestRecord(
      {
        method: "GET",
        url: "data:image/png;base64,THIS_IS_PRIVATE_IMAGE_DATA",
        type: "Image",
        status: 200,
        finished: true,
      },
      BASE_URL,
    );

    assert.equal(result.owner, "INLINE");
    assert.equal(result.resourceCategory, "INLINE_RESOURCE");
    assert.equal(result.classification, "INLINE_RESOURCE");
    assert.equal(result.mimeType, "image/png");

    assert.equal(JSON.stringify(result).includes("THIS_IS_PRIVATE_IMAGE_DATA"), false);
  });

  it("classifies a SauceDemo-origin blob URL separately", function () {
    const result = classifyRequest(
      {
        url: "blob:https://www.saucedemo.com/7d6d8e3a-0000-0000-0000-000000000000",
        type: "Image",
      },
      BASE_URL,
    );

    assert.equal(result.owner, "BLOB");
    assert.equal(result.embeddedOwner, "FIRST_PARTY");
    assert.equal(result.resourceCategory, "BLOB_RESOURCE");
    assert.equal(result.classification, "FIRST_PARTY_BLOB_RESOURCE");
    assert.equal(result.origin, "https://www.saucedemo.com");
  });

  it("keeps opaque blob URLs separate from HTTP ownership", function () {
    const result = classifyRequest(
      {
        url: "blob:null/7d6d8e3a-0000-0000-0000-000000000000",
        type: "Image",
      },
      BASE_URL,
    );

    assert.equal(result.owner, "BLOB");
    assert.equal(result.resourceCategory, "BLOB_RESOURCE");
    assert.equal(result.classification, "BLOB_RESOURCE");
  });

  it("classifies records without URL metadata as orphan lifecycle events", function () {
    const result = toSafeRequestRecord(
      {
        status: 401,
        type: "Other",
        finished: true,
      },
      BASE_URL,
    );

    assert.equal(result.owner, "UNKNOWN");
    assert.equal(result.resourceCategory, "ORPHAN_EVENT");
    assert.equal(result.classification, "ORPHAN_EVENT");
    assert.equal(result.status, 401);
  });

  it("classifies non-HTTP schemes separately", function () {
    const result = classifyRequest(
      {
        url: "chrome-extension://abcdefghijklmnop/content.js",
        type: "Script",
      },
      BASE_URL,
    );

    assert.equal(result.owner, "OTHER");
    assert.equal(result.resourceCategory, "OTHER_SCHEME_RESOURCE");
    assert.equal(result.classification, "OTHER_SCHEME_RESOURCE");
    assert.equal(result.scheme, "chrome-extension");
  });

  it("keeps the classification summary totals internally consistent", function () {
    const records = [
      toSafeRequestRecord(
        {
          url: "https://www.saucedemo.com/",
          type: "Document",
          status: 200,
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          url: "https://cdn.example.test/app.js",
          type: "Script",
          status: 200,
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          url: "data:image/svg+xml;base64,AAAA",
          type: "Image",
          status: 200,
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          url: "blob:https://www.saucedemo.com/id",
          type: "Image",
          status: 200,
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          url: "chrome-extension://abc/script.js",
          type: "Script",
          status: 200,
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          status: 200,
          type: "Other",
          finished: true,
        },
        BASE_URL,
      ),

      toSafeRequestRecord(
        {
          url: "not a valid URL",
          type: "Other",
          status: 0,
        },
        BASE_URL,
      ),
    ];

    const endpoints = groupApiEndpoints(records);

    const summary = buildClassificationSummary(records, endpoints);

    assert.equal(summary.totalNetworkRequests, 7);
    assert.equal(summary.classifiedRequests, 7);
    assert.equal(summary.unclassifiedRequests, 0);
    assert.equal(summary.inlineResourceRequests, 1);
    assert.equal(summary.blobResourceRequests, 1);
    assert.equal(summary.otherSchemeRequests, 1);
    assert.equal(summary.orphanEvents, 1);
    assert.equal(summary.invalidUrlRequests, 1);
  });
});

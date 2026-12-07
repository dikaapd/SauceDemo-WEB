const { describe, it, beforeEach, afterEach } = require("mocha");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { createOrdersServer } = require("../../fixtures/ordersPracticeApi");

async function readJson(response, expectedStatus) {
  const body = await response.text();
  assert.equal(
    response.status,
    expectedStatus,
    `${response.url} returned ${response.status}: ${body}`,
  );
  assert.match(response.headers.get("content-type") || "", /^application\/json\b/i);
  return JSON.parse(body);
}

describe("Orders Practice API", function () {
  let directory;
  let server;
  let baseUrl;

  async function startServer() {
    server = createOrdersServer(path.join(directory, "orders.json"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  }

  async function stopServer() {
    if (server?.listening) {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }

  function postOrder(input) {
    return fetch(`${baseUrl}/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  }

  beforeEach(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "orders-practice-"));
    await startServer();
  });

  afterEach(async function () {
    await stopServer();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("TC_API_ORDER_001 - creates an order and reads it back after a server restart", async function () {
    const input = { product: "Bike Light", quantity: 2 };
    const response = await postOrder(input);
    const created = await readJson(response, 201);
    assert.ok(
      Number.isSafeInteger(created.id) && created.id > 0,
      "Expected a positive order ID",
    );
    const expected = { id: created.id, ...input };
    assert.deepEqual(created, expected);
    const location = response.headers.get("location");
    assert.equal(location, `/orders/${created.id}`);

    await stopServer();
    await startServer();
    assert.deepEqual(await readJson(await fetch(baseUrl + location), 200), expected);
  });

  it("TC_API_ORDER_002 - rejects zero quantity and preserves existing orders", async function () {
    const valid = { product: "Backpack", quantity: 1 };
    const created = await readJson(await postOrder(valid), 201);
    const response = await postOrder({ product: "Bike Light", quantity: 0 });
    assert.deepEqual(await readJson(response, 422), { error: "invalid_quantity" });
    assert.deepEqual(await readJson(await fetch(`${baseUrl}/orders`), 200), [
      { id: created.id, ...valid },
    ]);
  });

  it("TC_API_ORDER_003 - reports an unknown order ID", async function () {
    const response = await fetch(`${baseUrl}/orders/1`);
    assert.deepEqual(await readJson(response, 404), { error: "not_found" });
  });
});

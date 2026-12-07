const http = require("node:http");
const fs = require("node:fs");

function sendJson(response, status, body, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json", ...headers });
  response.end(JSON.stringify(body));
}

async function createOrder(request, response, orders, storeFile) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);

  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return sendJson(response, 400, { error: "invalid_json" });
  }

  if (typeof input?.product !== "string" || !input.product.trim()) {
    return sendJson(response, 422, { error: "invalid_product" });
  }
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1) {
    return sendJson(response, 422, { error: "invalid_quantity" });
  }

  const order = {
    id: orders.length + 1,
    product: input.product,
    quantity: input.quantity,
  };
  fs.writeFileSync(storeFile + ".tmp", JSON.stringify([...orders, order]));
  fs.renameSync(storeFile + ".tmp", storeFile);
  orders.push(order);
  sendJson(response, 201, order, { Location: `/orders/${order.id}` });
}

function createOrdersServer(storeFile) {
  const orders = fs.existsSync(storeFile)
    ? JSON.parse(fs.readFileSync(storeFile, "utf8"))
    : [];

  async function handleRequest(request, response) {
    if (request.method === "POST" && request.url === "/orders") {
      return createOrder(request, response, orders, storeFile);
    }
    if (request.method === "GET" && request.url === "/orders") {
      return sendJson(response, 200, orders);
    }
    const match = /^\/orders\/(\d+)$/.exec(request.url);
    if (request.method === "GET" && match) {
      const order = orders.find((item) => item.id === Number(match[1]));
      if (order) return sendJson(response, 200, order);
    }
    sendJson(response, 404, { error: "not_found" });
  }

  return http.createServer((request, response) => {
    handleRequest(request, response).catch(() =>
      sendJson(response, 500, { error: "internal_error" }),
    );
  });
}

module.exports = { createOrdersServer };

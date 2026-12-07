const assert = require("node:assert/strict");

function toCents(amount) {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new TypeError(`Invalid monetary amount: ${amount}`);
  }

  return Math.round(amount * 100);
}

function assertOrderTotals(actualTotals, products, taxRate) {
  if (!Number.isFinite(taxRate) || taxRate < 0) {
    throw new TypeError("A valid expected tax rate is required");
  }

  const expectedSubtotal = products.reduce(
    (total, product) => total + toCents(product.price),
    0,
  );

  const expectedTax = Math.round(expectedSubtotal * taxRate);

  const expectedTotal = expectedSubtotal + expectedTax;

  assert.equal(
    toCents(actualTotals.subtotal),
    expectedSubtotal,
    "Incorrect order subtotal",
  );

  assert.equal(toCents(actualTotals.tax), expectedTax, "Incorrect order tax");

  assert.equal(toCents(actualTotals.total), expectedTotal, "Incorrect order total");
}

module.exports = { assertOrderTotals };

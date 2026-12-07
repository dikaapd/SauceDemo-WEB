# SauceDemo bug report

The 7 December 2026 review recorded the two failures below. Each entry uses the automated test ID so a reader can find the result in the CSV or rerun the individual check. The browser scenarios use Chrome and a standard SauceDemo demo account. [Recorded results](../reports/review-2026-12-07.csv) · [Test setup](../README.md)

## TC_CHECKOUT_008 — Checkout accepts a first name made up of spaces

**Impact.** A shopper can advance to order review without supplying a usable first name. The review also records a pass for `TC_CHECKOUT_002`, which checks a completely empty first-name field.

### Steps to reproduce

1. Sign in to SauceDemo with the standard demo account.
2. Add **Sauce Labs Backpack**, open the cart, and select **Checkout**.
3. In **First Name**, press the space bar three times. Enter `Tester` for **Last Name** and `17123` for **Zip/Postal Code**.
4. Select **Continue**.

**Expected.** Checkout stays on the information form and displays `Error: First Name is required`. The automated check expects a whitespace-only name to receive the same validation as an empty name. [Test case](../tests/checkout/checkout.test.js) · [Input and expected message](../fixtures/checkoutData.js)

**Actual.** Checkout advanced to **Checkout: Overview**. The saved screenshot shows one backpack on the overview page. [Overview screenshot](../screenshots/evidence/checkout-008-overview-2026-12-07.png)

**Retest.** Run the command below from the project root. A passing result requires both the correct page and the required-field message.

```sh
npm run test:ui -- --grep TC_CHECKOUT_008
```

## TC_CATALOG_008 — Backpack button still shows Remove after Reset App State

**Impact.** The cart badge clears, but the backpack button still tells the shopper the item can be removed. The suite marks this case as `KNOWN_BUG`. It failed in both the 3 December UI run and the 7 December review. [Earlier assertion result](../reports/archive/2026-12-03/mochawesome/index.json) · [7 December results](../reports/review-2026-12-07.csv)

### Steps to reproduce

1. Sign in with the standard demo account and open the product inventory with an empty cart.
2. Add **Sauce Labs Backpack**. Confirm the cart badge shows **1** and the product button reads **Remove**.
3. Open the navigation menu and select **Reset App State**.
4. Inspect the cart badge and the backpack button on the same page before refreshing.

**Expected.** The cart badge clears and the backpack button changes to **Add to cart**.

**Actual.** The cart badge cleared. The backpack button remained **Remove**. The earlier Mochawesome report captured this assertion for the same test. [Assertion details](../reports/archive/2026-12-03/mochawesome/index.json)

```text
AssertionError: Product button state mismatch after Reset App State. Product: Sauce Labs Backpack. Actual: Remove
```

**Workaround.** Refresh the inventory page. The companion test, `TC_CATALOG_009`, passed in the 7 December review and checks that the button returns to **Add to cart** while the cart remains empty. [Navigation tests](../tests/navigation/navigation.test.js) · [Recorded results](../reports/review-2026-12-07.csv)

**Retest.** Run both cases to check the immediate reset and the state after refresh.

```sh
npm run test:ui -- --grep "TC_CATALOG_00[89]"
```

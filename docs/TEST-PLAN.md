# SauceDemo regression test plan

**Planned on 8 December 2026 for the next portfolio regression run.** Verify that a shopper can sign in, choose products, and complete checkout with the correct items and totals. Recheck the two defects from the 7 December review and capture evidence of their current behavior. That review recorded 99 passes and two failures across 101 tests. [Baseline test report](TEST-REPORT.md) · [Defect evidence](BUG-REPORT.md)

## Scope and priorities

The eight rows below map the behaviors in the existing suites to checks for this run. The case IDs come from the tests. Where a suite uses descriptive titles, the link identifies the implementation. Time boxes include running the checks and inspecting their output.

| Order | Area and risk                                 | What to verify                                                                                                                                                                                                     | Automated coverage                                                                                                                                                                                   |   Time |
| ----: | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----: |
|     1 | Authentication and sessions · High            | A valid account reaches inventory. Locked and invalid accounts see an error. Refresh preserves a valid session, and logout prevents access to protected inventory.                                                 | [TC_LOGIN_001–008](../tests/auth/login.test.js) · [TC_SESSION_001–005](../tests/session/session.test.js)                                                                                             | 25 min |
|     2 | Navigation and reset · High                   | After adding the backpack and resetting, the badge clears and the button reads **Add to cart** before refresh. Repeat after refresh to distinguish the defect from its workaround.                                 | [TC_CATALOG_008 and 009 and menu checks](../tests/navigation/navigation.test.js)                                                                                                                     | 20 min |
|     3 | Local orders API · High                       | A created order survives a server restart. A zero quantity returns 422 and preserves prior orders. An unknown ID returns 404.                                                                                      | [TC_API_ORDER_001–003](../tests/api/orders.test.js)                                                                                                                                                  | 20 min |
|     4 | Cart · High                                   | Adding, removing, or re-adding one item affects only that item. Product names, prices, quantities, and the badge agree after navigation and refresh.                                                               | [TC_CART_001–015](../tests/cart/cart.test.js)                                                                                                                                                        | 30 min |
|     5 | Checkout and receipt · High                   | Required fields reject missing values, including a first name of three spaces. Canceling preserves the cart. A corrected order uses the revised items and totals, completes, and yields a PDF in the receipt test. | [TC_CHECKOUT_001–012 and TC_PDF_001](../tests/checkout/checkout.test.js)                                                                                                                             | 45 min |
|     6 | Catalog and details · Medium                  | Six products appear. Sorting follows the selected order. A product’s name, price, image, and cart action agree between its listing and detail page.                                                                | [Catalog](../tests/b_inventory/inventory.test.js) · [TC_PRODUCT_001–007](../tests/network/network-inventory.test.js) · [TC_PRODUCT_DETAIL_001–005](../tests/product-details/product-details.test.js) | 20 min |
|     7 | Request classification and discovery · Medium | The classifier distinguishes first-party requests, third-party requests, and resources. Discovery records scenario outcomes and produces a readable request inventory.                                             | [Classifier unit tests](../tests/api/api-classification.test.js) · [Initial discovery](../tests/api/api-discovery.test.js) · [DISC-V2.2](../tests/api/api-discovery-v2.test.js)                      | 25 min |
|     8 | Network checks · Medium                       | Captures show the expected redirects and HTTP responses, distinguish a missing resource from a connection failure, and record timing and headers. Review header findings even when the capture test passes.        | [Network suites](../tests/network/) including NET-007–012                                                                                                                                            | 25 min |

**Coverage decisions.** The empty-cart case, `TC_CHECKOUT_006`, records whether checkout completes. Keep it as an observation until the intended rule is agreed. Concurrent order submissions and double-click checkout are deferred because the current tests cover one shopper or request sequence at a time. Cross-browser, mobile, and load testing are outside this Chrome regression cycle. If time runs short, finish the high-risk rows first and record any deferred medium-risk checks individually.

## Environment and entry criteria

The portfolio maintainer owns execution, triage, and reporting. The estimate assumes one tester with one eight-hour window and no application changes to deploy. Start when the following checks are complete.

- Record the revision, run date, OS, Node.js version, and Chrome version. Install the locked dependencies with `npm ci` using the Node.js 22 version range in the [setup guide](../README.md).
- Configure the standard and locked demo accounts from [.env.example](../.env.example). Use synthetic checkout details and **Sauce Labs Backpack** for the two defect retests. The orders API suite creates its own local server and temporary data.
- Confirm the demo site is reachable, Chrome can download a PDF, and `npm run test:smoke` reaches inventory. If the site is unavailable, mark browser checks blocked and continue with the local classifier and orders API.

## Execution window

| Work                                           |        Time | Output                                                       |
| ---------------------------------------------- | ----------: | ------------------------------------------------------------ |
| Prepare environment, fixtures, and smoke check |      35 min | Environment record and smoke outcome                         |
| Run lint and formatting checks                 |      15 min | Tooling results                                              |
| Exercise the eight coverage rows               |     210 min | Test-level outcomes and failure evidence                     |
| Review assertions, waits, and failure evidence |      30 min | Classification of product, test, or environment issues       |
| Reconcile results and prepare reports          |      45 min | Dated test report and defect evidence                        |
| Confirm the recorded outcomes and hand off     |      25 min | List of remaining defects, blocked checks, and deferred work |
| **Reserved for investigation and retesting**   | **120 min** | Record time used and the reason                              |

**Capacity:** 360 minutes of planned work (75%) and 120 minutes of buffer (25%). Run `npm test` to collect a full-suite result. Use `npm run test:checkout:edge` and `npm run test:known-bugs` for focused investigation. Count each case once in the full-run total and record retries separately. For future estimates, compare actual minutes per activity with this budget.

## Exit criteria and evidence

- Every high-risk row has an outcome and evidence. A blocked high-risk row keeps the run incomplete. List every remaining failure or deferral with its reason.
- Record both known defect outcomes against their test IDs. A fix for checkout must keep the shopper on the form and display the required-field error. A fix for reset must restore the button before refresh.
- Reconcile executed, passed, failed, skipped, and blocked counts against the run output. Save dated evidence for the new run and preserve the 7 December baseline. [Test workbook](TEST-REPORT.xlsx) · [Bug workbook](BUG-REPORT.xlsx)

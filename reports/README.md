# Test evidence

## 7 December 2026 review

The review recorded 101 tests across the UI, network, request classifier, discovery, and local orders API suites. Of those, 99 passed and two failed. Checkout advanced with a whitespace-only first name (`TC_CHECKOUT_008`), and the backpack button still showed **Remove** after **Reset App State** (`TC_CATALOG_008`). [Test-level results (CSV)](review-2026-12-07.csv) · [Test report](../docs/TEST-REPORT.md) · [Bug report](../docs/BUG-REPORT.md)

## Archived UI runs

| Run             | Result                                          | Evidence                                                                                                                                                                                           |
| --------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3 December 2026 | 40 of 41 passed. The reset button check failed. | [Mochawesome HTML](archive/2026-12-03/mochawesome/index.html) · [JSON results](archive/2026-12-03/mochawesome/index.json)                                                                          |
| 1 December 2026 | 39 of 40 passed. The reset button check failed. | [Mochawesome HTML](archive/2026-12-01/mochawesome/index.html) · [JSON results](archive/2026-12-01/mochawesome/index.json) · [Sample checkout receipt](archive/2026-12-01/order-receipt-sample.pdf) |

To view an interactive report, clone or download the repository and open the archived `index.html` in a browser with its adjacent `assets/` folder in place. The JSON links open directly on GitHub.

A separate stable UI run on 3 December was reported as 55 passing tests. Its Mochawesome output was not retained.

## Network discovery

The initial inventory lists observed requests. The V2 and V2.2 captures include a summary for each scenario. In the V2.2 capture, all ten scenarios passed and the classifier observed zero first-party API requests. [Initial inventory](api-discovery/api-endpoints.json) · [V2 scenario summary](api-discovery/v2/scenario-summary.csv) · [V2.2 scenario summary](api-discovery/v2.2/scenario-summary-v2.2.csv)

## Generating a new UI report

Run `npm run test:report` from the project root and open `reports/mochawesome/index.html` in your browser. Each run replaces that local report. Dated copies for the portfolio live under `reports/archive/`.

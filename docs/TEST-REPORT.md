# SauceDemo test report

**7 December 2026 · 101 test results · 99 passed · 2 failed**

Two checks failed in the recorded review. Checkout accepted a first name containing only spaces, and resetting the app cleared the cart while leaving the backpack button labeled **Remove**. The standard checkout flow and PDF receipt download both passed. [Recorded results](../reports/review-2026-12-07.csv) · [Bug report and reproduction steps](BUG-REPORT.md)

## Results by area

| Area                                    | Passed | Failed | What the tests covered                                                                 |
| --------------------------------------- | -----: | -----: | -------------------------------------------------------------------------------------- |
| Authentication and sessions             |     13 |      0 | Valid and rejected logins, session persistence, logout, and protected inventory access |
| Catalog, inventory, and product details |     19 |      0 | Product listings, sorting, prices, images, and adding products                         |
| Shopping cart                           |     15 |      0 | Quantities, prices, item removal, and cart contents after a refresh                    |
| Checkout and PDF receipt                |     12 |      1 | Form validation, cancellation, order totals, completion, and receipt download          |
| Navigation menu                         |      8 |      1 | Menu links, logout, and product state after an app reset                               |
| Request classification and discovery    |     14 |      0 | Classifier rules and two browser-based discovery tests                                 |
| Local orders API                        |      3 |      0 | Order persistence after restart, rejection of zero quantity, and unknown order IDs     |
| Network checks                          |     15 |      0 | Requests, responses, redirects, error handling, timing, reliability, and headers       |
| **Total**                               | **99** |  **2** | **101 recorded results**                                                               |

Each CSV row counts once. For example, the discovery test that exercises ten scenarios contributes one result. The checkout count includes `TC_CHECKOUT_006`, which passed by observing that an empty cart could complete checkout. Its `OBSERVED_BEHAVIOR` label leaves the intended product rule open. [Test-level results](../reports/review-2026-12-07.csv) · [Checkout tests](../tests/checkout/checkout.test.js)

## Evidence and scope

The figures summarize the saved 7 December review. The CSV records each test name, outcome, and duration. The application build, operating system, and browser version for that run are unknown. The project uses Mocha and Selenium WebDriver with Chrome for browser tests and starts a local server for the orders API. [Project setup](../README.md)

The retained Mochawesome report covers an earlier UI run on 3 December 2026. It records 40 passes and one failure in 41 tests. Its assertion message provides historical evidence for the reset issue. [Earlier UI report](../reports/archive/2026-12-03/mochawesome/index.html) · [Machine-readable results](../reports/archive/2026-12-03/mochawesome/index.json)

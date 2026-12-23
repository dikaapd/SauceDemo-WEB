# SauceDemo Automated Tests

[![QA Automation Quality Checks](https://github.com/dikaapd/SauceDemo-WEB/actions/workflows/ci.yml/badge.svg)](https://github.com/dikaapd/SauceDemo-WEB/actions/workflows/ci.yml)

| | |
| --- | --- |
| **Application under test** | [SauceDemo (Swag Labs)](https://www.saucedemo.com/) |
| **Stack** | JavaScript (Node.js 22), Selenium WebDriver, Mocha, Mochawesome, PixelMatch, ESLint, Prettier |
| **Scope** | 101 tests: UI (login, sessions, catalog, product details, cart, checkout, navigation), Chrome network checks, request classifier unit tests, local orders API |
| **Latest review** | 7 December 2026: 99 passed, 2 failed on real defects ([bug report](docs/BUG-REPORT.md)) |
| **QA documents** | [Test plan](docs/TEST-PLAN.md) · [Test report](docs/TEST-REPORT.md) · [Bug report](docs/BUG-REPORT.md) |

This project tests the shopping flow in SauceDemo (Swag Labs), from signing in and selecting products to completing an order and checking its PDF receipt. The tests use JavaScript and Mocha. Selenium WebDriver controls Chrome, and the page objects in `pages/` define how the tests interact with each page.

The project also checks network traffic recorded by Chrome and tests a practice API for orders. The orders API suite starts its own local server and runs without Chrome or a SauceDemo account.

## Test plan and reports

The next regression cycle focuses on login and sessions, cart contents, checkout totals and receipts, the orders API, and the two previously failing cases. The plan maps each area to its tests and reserves two hours of the proposed eight-hour window for investigation and retesting. [Read the regression test plan](docs/TEST-PLAN.md).

The 7 December 2026 review recorded **99 passes and 2 failures across 101 tests**. The failures cover a whitespace-only first name accepted at checkout and a product button that still shows **Remove** after the cart is reset.

- Test results by area and individual case. [Markdown summary](docs/TEST-REPORT.md) · [Excel workbook](docs/TEST-REPORT.xlsx)
- Bug reproduction steps, expected and actual behavior, and supporting evidence. [Markdown report](docs/BUG-REPORT.md) · [Excel workbook](docs/BUG-REPORT.xlsx)
- [Test results and archived reports](reports/README.md)

## Setup

Use Node.js 22 (version 22.13.0 or later in the 22.x series) with npm. Browser tests require Google Chrome and access to SauceDemo. Run the following commands from the project root.

1. Install the dependency versions specified in `package-lock.json`.

   ```powershell
   npm ci
   ```

2. Set up `.env` for browser tests. This PowerShell command copies the example configuration if the local file does not already exist.

   ```powershell
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

3. Open `.env` and set `SAUCE_USERNAME` and `SAUCE_PASSWORD` to the demo credentials listed on the SauceDemo login page. Replace the example password placeholder, `replace_with_demo_password`. You can also set the application URL (`SAUCE_BASE_URL`) and checkout form values in this file. [See the example configuration](.env.example).

4. Run the smoke test to check that Chrome can open SauceDemo and sign in with your demo credentials.

   ```powershell
   npm run test:smoke
   ```

## Running the tests

| Command                          | Coverage                                                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:unit`              | Tests network request classification without a browser.                                                                           |
| `npm run test:api:orders`        | Checks order creation, persistence after a server restart, rejection of zero quantities, and the response to an unknown order ID. |
| `npm run test:ui`                | Runs all UI tests in headless Chrome, covering login, sessions, the catalog, product details, the cart, checkout, and navigation. |
| `npm run test:ui:headed`         | Runs the UI tests with the Chrome window visible.                                                                                 |
| `npm run test:regression:stable` | Runs the UI regression suite, excluding cases tagged `KNOWN_BUG`.                                                                 |
| `npm run test:known-bugs`        | Runs cases tagged `KNOWN_BUG`, including the product button state check after **Reset App State** (`TC_CATALOG_008`).             |
| `npm run test:cart:edge`         | Tests cart edge cases, including removing items, adding them again, and retaining items after a page refresh.                     |
| `npm run test:checkout:edge`     | Tests checkout edge cases, including canceling checkout and completing an order after correcting a missing postal code.           |
| `npm run test:network`           | Checks requests, responses, redirects, and load times using Chrome network logs.                                                  |
| `npm run test:api:v2`            | Runs classification tests and records and groups network requests during browser scenarios.                                       |
| `npm test`                       | Runs every `*.test.js` file under `tests/`, including UI, network, and API tests.                                                 |

Run `npm run` to list all available scripts.

## Reading the results

Run `npm run test:report` to generate a Mochawesome report for the full UI suite. Open `reports/mochawesome/index.html` in a browser to review each scenario. The same results are available in `index.json`. Each run of this command overwrites the previous report.

| Location                 | Contents                                                                  |
| ------------------------ | ------------------------------------------------------------------------- |
| `screenshots/actual/`    | UI test screenshots. Each filename includes the test case and its status. |
| `reports/orders/`        | PDF order receipts downloaded during checkout tests.                      |
| `reports/api-discovery/` | Network request inventories and scenario summaries in JSON and CSV.       |
| `reports/archive/`       | Reports and sample artifacts from earlier runs.                           |

## Project structure and CI

- `tests/` contains Mocha scenarios grouped by feature or test type.
- `pages/` contains page locators and actions such as signing in, selecting products, and proceeding to checkout.
- `fixtures/` contains test data and the local orders API implementation.
- `config/` defines browser settings, URLs, credentials, and timeouts. `utils/` contains shared functions for sessions, screenshots, PDFs, and network logging.

GitHub Actions runs `npm ci`, `npm run lint`, `npm run test:unit`, and `npm run test:api:orders` on pull requests, on pushes to `main` or `master`, and when the workflow is triggered manually. [See the CI workflow](.github/workflows/ci.yml).

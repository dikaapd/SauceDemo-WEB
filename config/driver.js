const fs = require("node:fs");
const { Builder } = require("selenium-webdriver");
const chrome = require("selenium-webdriver/chrome");

const config = require("./config");

function createChromeOptions({ captureNetwork }) {
  const options = new chrome.Options();

  options.setUserPreferences({
    "download.default_directory": config.paths.orderDownloads,
    "download.prompt_for_download": false,
    "download.directory_upgrade": true,
    "plugins.always_open_pdf_externally": true,

    credentials_enable_service: false,
    credentials_enable_autosignin: false,
    "profile.password_manager_enabled": false,
    "profile.password_manager_leak_detection": false,
  });

  options.addArguments("--disable-features=PasswordLeakDetection");

  options.addArguments(
    `--window-size=${config.viewport.width},${config.viewport.height}`,
  );

  if (!config.headed) {
    options.addArguments("--headless=new");
  }

  if (captureNetwork) {
    options.setPerfLoggingPrefs({
      enableNetwork: true,
      enablePage: true,
    });
  }

  return options;
}

async function createDriver({ captureNetwork = false } = {}) {
  fs.mkdirSync(config.paths.orderDownloads, { recursive: true });

  const builder = new Builder()
    .forBrowser("chrome")
    .setChromeOptions(createChromeOptions({ captureNetwork }));

  if (captureNetwork) {
    builder.setLoggingPrefs({ performance: "ALL" });
  }

  const driver = await builder.build();

  try {
    await driver.manage().setTimeouts({
      implicit: config.timeouts.implicit,
      pageLoad: config.timeouts.pageLoad,
      script: config.timeouts.script,
    });

    return driver;
  } catch (error) {
    await driver.quit().catch(() => {});
    throw error;
  }
}

module.exports = createDriver;

const { captureEvidence } = require("./evidenceHelper");

async function captureScreenshotAndQuit(driver, test) {
  if (!driver) {
    return;
  }

  try {
    await captureEvidence(driver, test);
  } catch (error) {
    console.warn(`Unable to capture screenshot: ${error.message}`);
  } finally {
    await driver.quit();
  }
}

module.exports = { captureScreenshotAndQuit };

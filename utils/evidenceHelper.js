const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const config = require("../config/config");

async function captureEvidence(driver, test) {
  if (!driver || !test) {
    return null;
  }

  const directory = path.join(config.paths.screenshots, "actual");

  await fs.mkdir(directory, { recursive: true });

  const testName = test
    .fullTitle()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 120);

  const fileName = `${testName}-${test.state || "unknown"}-` + `${randomUUID()}.png`;

  const filePath = path.join(directory, fileName);

  const screenshot = await driver.takeScreenshot();

  await fs.writeFile(filePath, Buffer.from(screenshot, "base64"));

  return filePath;
}

module.exports = { captureEvidence };

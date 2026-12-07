const fs = require("node:fs/promises");
const path = require("node:path");
const pixelmatch = require("pixelmatch");
const { PNG } = require("pngjs");

const config = require("../config/config");

function createTestName(test) {
  return test
    .fullTitle()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_");
}

async function compareWithBaseline(actualBuffer, baselinePath, diffPath) {
  const baselineBuffer = await fs.readFile(baselinePath);
  const baseline = PNG.sync.read(baselineBuffer);
  const actual = PNG.sync.read(actualBuffer);

  if (baseline.width !== actual.width || baseline.height !== actual.height) {
    throw new Error(
      `Ukuran screenshot berbeda. Baseline: ${baseline.width}x${baseline.height}; ` +
        `actual: ${actual.width}x${actual.height}.`,
    );
  }

  const diff = new PNG({ width: actual.width, height: actual.height });
  const differentPixels = pixelmatch(
    baseline.data,
    actual.data,
    diff.data,
    actual.width,
    actual.height,
    { threshold: config.visual.threshold },
  );

  const totalPixels = actual.width * actual.height;
  const diffRatio = differentPixels / totalPixels;

  if (differentPixels > 0) {
    await fs.writeFile(diffPath, PNG.sync.write(diff));
  } else {
    await fs.rm(diffPath, { force: true });
  }

  if (diffRatio > config.visual.maxDiffRatio) {
    throw new Error(
      `Visual regression terdeteksi: ${(diffRatio * 100).toFixed(2)}% ` +
        `piksel berbeda (batas ${config.visual.maxDiffRatio * 100}%). ` +
        `Lihat: ${diffPath}`,
    );
  }

  return { differentPixels, diffRatio, diffPath };
}

async function saveTestScreenshot(driver, test) {
  if (!driver || !test) {
    return null;
  }

  const directories = {
    actual: path.join(config.paths.screenshots, "actual"),
    baseline: path.join(config.paths.screenshots, "baseline"),
    diff: path.join(config.paths.screenshots, "diff"),
  };

  await Promise.all(
    Object.values(directories).map((directory) =>
      fs.mkdir(directory, { recursive: true }),
    ),
  );

  const testName = createTestName(test);
  const status = test.state || "unknown";
  const timestamp = Date.now();
  const actualPath = path.join(
    directories.actual,
    `${testName}-${status}-${timestamp}.png`,
  );
  const baselinePath = path.join(directories.baseline, `${testName}.png`);
  const diffPath = path.join(directories.diff, `${testName}-diff.png`);
  const screenshotBuffer = Buffer.from(await driver.takeScreenshot(), "base64");

  await fs.writeFile(actualPath, screenshotBuffer);

  if (test.state !== "passed" || config.headed) {
    return actualPath;
  }

  const currentUrl = await driver.getCurrentUrl();
  const appOrigin = new URL(config.baseUrl).origin;

  if (new URL(currentUrl).origin !== appOrigin) {
    return actualPath;
  }

  if (config.visual.update) {
    await fs.writeFile(baselinePath, screenshotBuffer);
    console.log(`Baseline diperbarui: ${baselinePath}`);
    return actualPath;
  }

  try {
    await fs.access(baselinePath);
  } catch {
    console.warn(
      `Baseline belum tersedia untuk "${testName}". ` +
        "Jalankan npm run test:update setelah meninjau screenshot.",
    );
    return actualPath;
  }

  const result = await compareWithBaseline(screenshotBuffer, baselinePath, diffPath);

  if (result.differentPixels > 0) {
    console.log(`Visual comparison: ${(result.diffRatio * 100).toFixed(2)}% berbeda.`);
  }

  return actualPath;
}

module.exports = saveTestScreenshot;

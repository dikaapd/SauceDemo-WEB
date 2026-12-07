const fs = require("node:fs/promises");
const path = require("node:path");

async function getPdfSnapshot(directory) {
  await fs.mkdir(directory, { recursive: true });
  const fileNames = await fs.readdir(directory);
  const snapshot = new Map();

  for (const fileName of fileNames.filter((name) =>
    name.toLowerCase().endsWith(".pdf"),
  )) {
    const filePath = path.join(directory, fileName);
    const stats = await fs.stat(filePath);
    snapshot.set(fileName, { size: stats.size, modifiedAt: stats.mtimeMs });
  }

  return snapshot;
}

async function waitForDownloadedPdf(
  directory,
  previousSnapshot,
  { timeout = 20000, interval = 500 } = {},
) {
  const deadline = Date.now() + timeout;
  const observedSizes = new Map();

  while (Date.now() < deadline) {
    const fileNames = await fs.readdir(directory);
    const pdfNames = fileNames.filter((name) => name.toLowerCase().endsWith(".pdf"));

    for (const fileName of pdfNames) {
      const filePath = path.join(directory, fileName);
      const stats = await fs.stat(filePath);
      const previous = previousSnapshot.get(fileName);
      const isNewOrUpdated =
        !previous ||
        previous.size !== stats.size ||
        previous.modifiedAt !== stats.mtimeMs;

      if (!isNewOrUpdated) {
        continue;
      }

      try {
        await fs.access(`${filePath}.crdownload`);
        continue;
      } catch {
        // Chrome temporary download file is not present.
      }

      if (observedSizes.get(fileName) === stats.size && stats.size >= 5) {
        const fileBuffer = await fs.readFile(filePath);
        const signature = fileBuffer.subarray(0, 5).toString("ascii");

        if (signature !== "%PDF-") {
          throw new Error(`File yang diunduh bukan PDF valid: ${filePath}`);
        }

        return filePath;
      }

      observedSizes.set(fileName, stats.size);
    }

    await new Promise((resolve) => setTimeout(resolve, interval));
  }

  throw new Error(`PDF order tidak selesai diunduh dalam ${timeout / 1000} detik.`);
}

module.exports = { getPdfSnapshot, waitForDownloadedPdf };

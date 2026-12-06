/* global document */
import { chromium } from "playwright-core";
import { buildBookHtml } from "./html.js";

/** Where a Chromium binary might be. Playwright's own download is tried first. */
export function findChromium(env = process.env) {
  return env.CHROMIUM_PATH || undefined;
}

/**
 * Draw the pages in a headless browser, measure which text boxes overflow in real fonts,
 * and return the PDF bytes. assetUrl maps an asset id to a data: URL so no network is needed.
 */
export async function renderBookPdf({ pages, assetUrl, draft = true, executablePath = findChromium() }) {
  if (!pages.length) throw Object.assign(new Error("No pages to render"), { code: "NO_PAGES" });
  const browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] }).catch((err) => {
    throw Object.assign(new Error(`Could not start the browser for PDF rendering: ${err.message.split("\n")[0]}. Run "npx playwright install chromium" or set CHROMIUM_PATH.`), { code: "BROWSER_UNAVAILABLE" });
  });
  try {
    const page = await browser.newPage();
    await page.setContent(buildBookHtml({ pages, assetUrl, draft }), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll(".text")]
        .filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
        .map((el) => ({ pageId: el.closest(".page").dataset.page, element: el.dataset.id })),
    );
    const first = pages[0].scene;
    const pdf = await page.pdf({ width: `${first.widthMm}mm`, height: `${first.heightMm}mm`, printBackground: true, preferCSSPageSize: true });
    return { pdf: Buffer.from(pdf), overflow, pageCount: pages.length };
  } finally {
    await browser.close();
  }
}

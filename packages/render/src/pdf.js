/* global document */
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { buildBookHtml } from "./html.js";

const PT_PER_MM = 72 / 25.4;

/**
 * Mark where the page is cut. Browsers write only the full page size, but printers read the
 * TrimBox (the finished page) and BleedBox (the page plus bleed) to know what to cut and keep.
 */
export async function addPrintBoxes(pdfBytes, { widthMm, heightMm, bleedMm }) {
  const doc = await PDFDocument.load(pdfBytes);
  const b = bleedMm * PT_PER_MM;
  const w = widthMm * PT_PER_MM;
  const h = heightMm * PT_PER_MM;
  for (const page of doc.getPages()) {
    page.setBleedBox(0, 0, w + 2 * b, h + 2 * b);
    page.setTrimBox(b, b, w, h);
  }
  return Buffer.from(await doc.save());
}

/** Where a Chromium binary might be. Playwright's own download is tried first. */
export function findChromium(env = process.env) {
  return env.CHROMIUM_PATH || undefined;
}

/**
 * Draw the pages in a headless browser, measure which text boxes overflow in real fonts,
 * and return the PDF bytes. assetUrl maps an asset id to a data: URL so no network is needed.
 * With `print` ({ bleedMm, pageNumbers, footerText }) the pages are bigger by the bleed and the
 * PDF carries TrimBox and BleedBox.
 */
export async function renderBookPdf({
  pages,
  assetUrl,
  draft = true,
  print = null,
  executablePath = findChromium(),
}) {
  if (!pages.length)
    throw Object.assign(new Error("No pages to render"), { code: "NO_PAGES" });
  const browser = await chromium
    .launch({
      executablePath,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    })
    .catch((err) => {
      throw Object.assign(
        new Error(
          `Could not start the browser for PDF rendering: ${err.message.split("\n")[0]}. Run "npx playwright install chromium" or set CHROMIUM_PATH.`,
        ),
        { code: "BROWSER_UNAVAILABLE" },
      );
    });
  try {
    const page = await browser.newPage();
    await page.setContent(buildBookHtml({ pages, assetUrl, draft, print }), {
      waitUntil: "load",
    });
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll(".text")]
        .filter(
          (el) =>
            el.scrollHeight > el.clientHeight + 1 ||
            el.scrollWidth > el.clientWidth + 1,
        )
        .map((el) => ({
          pageId: el.closest(".page").dataset.page,
          element: el.dataset.id,
        })),
    );
    const first = pages[0].scene;
    const bleed = print?.bleedMm ?? 0;
    const pdf = await page.pdf({
      width: `${first.widthMm + 2 * bleed}mm`,
      height: `${first.heightMm + 2 * bleed}mm`,
      printBackground: true,
      preferCSSPageSize: true,
    });
    const bytes = print
      ? await addPrintBoxes(pdf, {
          widthMm: first.widthMm,
          heightMm: first.heightMm,
          bleedMm: bleed,
        })
      : Buffer.from(pdf);
    return { pdf: bytes, overflow, pageCount: pages.length };
  } finally {
    await browser.close();
  }
}

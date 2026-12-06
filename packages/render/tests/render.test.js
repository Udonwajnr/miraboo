import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { buildBookHtml, fontFaceCss, EMBEDDED_FAMILIES, renderBookPdf } from "../src/index.js";

let browserSkip = false;
before(async () => {
  try {
    await (await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] })).close();
  } catch {
    browserSkip = "no Chromium available (run: npx playwright-core install chromium)";
  }
});

const scene = (fontFamily) => ({
  widthMm: 210, heightMm: 297, background: "#FFF9E8",
  elements: [
    { id: "t", type: "text", text: "Milo and the Little Light", x: 20, y: 20, w: 170, h: 30, fontFamily, fontSizePt: 28, align: "left", lineHeight: 1.3, color: "#1E2B26", zIndex: 1 },
    { id: "e", type: "vectorExercise", exerciseKind: "maze", seed: "s", payload: { cols: 6, rows: 7 }, x: 20, y: 60, w: 170, h: 200, zIndex: 1 },
  ],
});

test("the brand fonts are embedded as data, so no network is needed", () => {
  const css = fontFaceCss();
  for (const family of EMBEDDED_FAMILIES) assert.ok(css.includes(`font-family:'${family}'`), family);
  assert.ok(!/url\(https?:/.test(css));
  assert.deepEqual(EMBEDDED_FAMILIES.sort(), ["DM Sans", "Fredoka", "Lora", "Nunito"]);
});

test("the page HTML marks drafts and draws exercises as inline SVG", () => {
  const html = buildBookHtml({ pages: [{ pageId: "p1", scene: scene("Fredoka") }], assetUrl: () => "" });
  assert.match(html, /class="draft"/);
  assert.match(html, /<svg [^>]*viewBox="0 0 170 200"/);
  assert.doesNotMatch(buildBookHtml({ pages: [{ pageId: "p1", scene: scene("Fredoka") }], assetUrl: () => "", draft: false }), /class="draft"/);
});

test("text in a document is escaped, never run", () => {
  const evil = scene("Fredoka");
  evil.elements[0].text = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const html = buildBookHtml({ pages: [{ pageId: "p1", scene: evil }], assetUrl: () => "" });
  assert.ok(!html.includes("<script>alert(2)"));
  assert.ok(!html.includes('<img src=x'));
});

test("the PDF carries the brand font, and overflow is reported with real fonts", async (t) => {
  if (browserSkip) return t.skip(browserSkip);
  const ok = await renderBookPdf({ pages: [{ pageId: "p1", scene: scene("Fredoka") }], assetUrl: () => "", executablePath: process.env.CHROMIUM_PATH || undefined });
  assert.equal(ok.pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(ok.pdf.toString("latin1"), /Fredoka/, "the font is named inside the file");
  assert.deepEqual(ok.overflow, []);

  const tight = scene("Fredoka");
  tight.elements[0].h = 8;
  tight.elements[0].text = "Milo and the Little Light ".repeat(8);
  const bad = await renderBookPdf({ pages: [{ pageId: "p1", scene: tight }], assetUrl: () => "", executablePath: process.env.CHROMIUM_PATH || undefined });
  assert.deepEqual(bad.overflow, [{ pageId: "p1", element: "t" }]);
});

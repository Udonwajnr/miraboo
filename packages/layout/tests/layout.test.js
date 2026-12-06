import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATE_REGISTRY, DEFAULT_THEME } from "@mirabo/db";
import { sceneSchema } from "@mirabo/contracts";
import { estimateText, fitText, composePage, runPreflight, effectiveDpi } from "../src/index.js";

const brief = { category: "STORYBOOK", ageMin: 4, ageMax: 7, totalPages: 2, pageSize: "A4" };
const book = { id: "b1", title: "Milo and the Little Light", categoryKey: "STORYBOOK" };
const art = (over = {}) => ({ id: "a1", width: 2480, height: 3508, mimeType: "image/png", reviewStatus: "APPROVED", metadata: { safeTextArea: "bottom" }, ...over });
const compose = (page, assets = []) => composePage({ page, book, brief, templates: TEMPLATE_REGISTRY, theme: DEFAULT_THEME, assetsById: new Map(assets.map((a) => [a.id, a])) });

test("text fitting: short text fits, a wall of text does not, and shrinking helps up to a floor", () => {
  assert.equal(estimateText({ text: "Hi", widthMm: 100, heightMm: 20, fontSizePt: 18 }).fits, true);
  assert.equal(estimateText({ text: "word ".repeat(200), widthMm: 100, heightMm: 20, fontSizePt: 18 }).fits, false);
  const medium = "word ".repeat(40);
  const fit = fitText({ text: medium, widthMm: 100, heightMm: 40, startPt: 24, minPt: 9 });
  assert.equal(fit.fits, true);
  assert.ok(fit.shrunk && fit.fontSizePt < 24);
  assert.equal(fitText({ text: "word ".repeat(2000), widthMm: 100, heightMm: 20, startPt: 24, minPt: 9 }).fits, false);
});

test("a story page with art leaves the text over the bottom when the art asked for it", () => {
  const { scene, templateKey, warnings } = compose({ pageId: "p02", order: 2, type: "STORY", content: { text: "Milo held his little lantern." }, assetIds: ["a1"] }, [art()]);
  assert.equal(templateKey, "story_full_page");
  assert.deepEqual(warnings, []);
  sceneSchema.parse(scene);
  const image = scene.elements.find((e) => e.type === "image");
  const text = scene.elements.find((e) => e.type === "text");
  assert.equal(image.assetId, "a1");
  assert.ok(text.zIndex > image.zIndex, "text sits above the picture");
  assert.equal(text.text, "Milo held his little lantern.");
  assert.equal(text.contentKey, "content.text", "editing the text can update the content");
  assert.ok(text.fontSizePt >= 18, "young readers get large type");
});

test("a story page with space on top uses the image-on-top template, and no art falls back to text only", () => {
  assert.equal(compose({ pageId: "p02", type: "STORY", content: { text: "Hi" }, assetIds: ["a1"] }, [art({ metadata: { safeTextArea: "top" } })]).templateKey, "story_image_top");
  const none = compose({ pageId: "p02", type: "STORY", content: { text: "Hi" }, assetIds: [] });
  assert.equal(none.templateKey, "story_text_only");
});

test("covers carry the title and age range; a missing picture is reported, not hidden", () => {
  const { scene, warnings } = compose({ pageId: "p01", type: "FRONT_COVER", content: {}, assetIds: [] });
  assert.ok(scene.elements.some((e) => e.type === "text" && e.text === "Milo and the Little Light"));
  assert.ok(scene.elements.some((e) => e.type === "text" && e.text === "Ages 4 to 7"));
  assert.ok(warnings.some((w) => w.code === "MISSING_ART"));
});

test("overflowing text is flagged, and composing is repeatable", () => {
  const page = { pageId: "p02", type: "STORY", content: { text: "word ".repeat(400) }, assetIds: ["a1"] };
  const a = compose(page, [art()]);
  assert.ok(a.warnings.some((w) => w.code === "TEXT_OVERFLOW"));
  assert.deepEqual(compose(page, [art()]).scene, a.scene);
});

test("effective resolution accounts for the placed size", () => {
  // 2480 px across 210 mm is 300 dpi.
  assert.equal(effectiveDpi({ asset: { width: 2480, height: 3508 }, element: { w: 210, h: 297, fit: "cover" } }), 300);
  assert.ok(effectiveDpi({ asset: { width: 1024, height: 1024 }, element: { w: 210, h: 297, fit: "cover" } }) < 150);
});

function bookWith(assetOver = {}, pageText = "Hello") {
  const a = art(assetOver);
  const pages = [
    { pageId: "p01", order: 1, type: "FRONT_COVER", content: {}, assetIds: ["a1"] },
    { pageId: "p02", order: 2, type: "STORY", content: { text: pageText }, assetIds: ["a1"] },
  ].map((p) => ({ ...p, scene: compose(p, [a]).scene }));
  return { pages, assetsById: new Map([[a.id, a]]) };
}

test("preflight: a clean book has no critical findings but still asks for human review", () => {
  const { pages, assetsById } = bookWith();
  const r = runPreflight({ book, brief, pages, assetsById });
  assert.equal(r.summary.critical, 0, JSON.stringify(r.issues));
  assert.equal(r.summary.printReady, true);
  assert.ok(r.issues.some((i) => i.code === "HUMAN_REVIEW_REQUIRED"));
});

test("preflight: low resolution, wrong page count, missing art, overflow and missing assets are caught", () => {
  const low = runPreflight({ book, brief, ...bookWith({ width: 1024, height: 1024 }) });
  assert.ok(low.issues.some((i) => i.code === "LOW_RESOLUTION" && i.severity === "CRITICAL"));
  assert.equal(low.summary.printReady, false);

  const { pages, assetsById } = bookWith();
  assert.ok(runPreflight({ book, brief: { ...brief, totalPages: 5 }, pages, assetsById }).issues.some((i) => i.code === "PAGE_COUNT"));
  assert.ok(runPreflight({ book, brief, pages, assetsById: new Map() }).issues.some((i) => i.code === "ASSET_MISSING"));

  const noArt = pages.map((p) => ({ ...p, scene: { ...p.scene, elements: p.scene.elements.filter((e) => e.type !== "image") } }));
  assert.ok(runPreflight({ book, brief, pages: noArt, assetsById }).issues.some((i) => i.code === "MISSING_ART"));

  const long = bookWith({}, "word ".repeat(400));
  assert.ok(runPreflight({ book, brief, ...long }).issues.some((i) => i.code === "TEXT_OVERFLOW"));

  const broken = pages.map((p, i) => (i ? { ...p, scene: { widthMm: -1 } } : p));
  assert.ok(runPreflight({ book, brief, pages: broken, assetsById }).issues.some((i) => i.code === "SCENE_INVALID"));
});

test("preflight: rejected art and soft resolution warnings are reported at the right level", () => {
  assert.ok(runPreflight({ book, brief, ...bookWith({ reviewStatus: "REJECTED" }) }).issues.some((i) => i.code === "ASSET_REJECTED"));
  const soft = runPreflight({ book, brief, ...bookWith({ width: 1800, height: 2546 }) });
  assert.ok(soft.issues.some((i) => i.code === "BELOW_TARGET_DPI" && i.severity === "WARNING"));
  assert.equal(soft.summary.critical, 0);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { briefSchema, CATEGORIES } from "@mirabo/contracts";
import { applyCategory, applyArtStyle, applyAdvice, adviceRows, emptyForm, settingsFor, settingsThatWouldBeLost, toBriefBody, toMm } from "../src/lib/newBook.js";

// The categories as the API sends them to the form.
const categories = CATEGORIES.map((c) => ({ key: c.key, name: c.label, enabled: c.enabled, group: c.group, subcategories: c.subcategories, options: c.options, defaults: c.defaults, ageMin: c.ageMin, ageMax: c.ageMax }));
const cat = (key) => categories.find((c) => c.key === key);
const styles = [{ key: "WATERCOLOR", label: "Watercolor", prompt: "soft watercolour", palette: "warm pastels" }, { key: "FLAT_EDUCATIONAL", label: "Flat educational", prompt: "clean flat vector", palette: "mint, yellow" }, { key: "CUSTOM", label: "Custom", prompt: "", palette: "" }];

test("choosing a category loads its defaults for fields the founder has not touched", () => {
  const { form, kept } = applyCategory(emptyForm(), new Set(), cat("PRESCHOOL_WORKBOOK"), styles);
  assert.equal(form.category, "PRESCHOOL_WORKBOOK");
  assert.equal(form.totalPages, 40);
  assert.equal(form.pageSize, "LETTER");
  assert.equal(form.ageMin, 3);
  assert.equal(form.artStyleKey, "FLAT_EDUCATIONAL");
  assert.equal(form.style, "clean flat vector");
  assert.deepEqual(kept, []);
  assert.equal(form.settings.answerKey, true, "its own options get their defaults");
});

test("values the founder typed are kept, and the form says so", () => {
  const touched = new Set(["totalPages", "pageSize"]);
  const start = { ...emptyForm(), totalPages: 24, pageSize: "A4" };
  const { form, kept } = applyCategory(start, touched, cat("STORYBOOK"), styles);
  assert.equal(form.totalPages, 24);
  assert.equal(form.pageSize, "A4");
  assert.equal(form.ageMin, 3, "untouched fields still follow the category");
  assert.deepEqual(kept.map((k) => k.field).sort(), ["pageSize", "totalPages"]);
  assert.equal(kept.find((k) => k.field === "totalPages").suggested, 32);
});

test("compatible option values survive a category change and the rest reset", () => {
  const story = settingsFor(cat("STORYBOOK"), { theme: "friendship", wordsPerPage: 200, narrativeVoice: "rhyming" });
  assert.equal(story.theme, "friendship");
  assert.equal(story.narrativeVoice, "rhyming");
  assert.equal(story.wordsPerPage, 40, "200 is out of range for the option, so the default returns");
  const bedtime = settingsFor(cat("COLORING_CHILD"), story);
  assert.equal(bedtime.theme, "friendship", "a shared option name carries over");
  assert.equal("wordsPerPage" in bedtime, false);
});

test("the form warns before dropping options the founder set", () => {
  const form = { ...emptyForm(), category: "STORYBOOK", settings: { theme: "friendship", lesson: "Be kind", wordsPerPage: 40 } };
  const defaults = { theme: "", lesson: "", wordsPerPage: 40 };
  assert.deepEqual(settingsThatWouldBeLost(form, cat("COLORING_CHILD"), defaults), ["lesson"]);
  assert.deepEqual(settingsThatWouldBeLost(form, cat("STORYBOOK"), defaults), []);
});

test("a style preset fills the style and colours, unless the colours are the founder's own", () => {
  const a = applyArtStyle(emptyForm(), new Set(), styles[1]);
  assert.equal(a.style, "clean flat vector");
  assert.equal(a.palette, "mint, yellow");
  const b = applyArtStyle({ ...emptyForm(), palette: "my colours" }, new Set(["palette"]), styles[1]);
  assert.equal(b.palette, "my colours");
  assert.equal(applyArtStyle(emptyForm(), new Set(), styles[2]).artStyleKey, "CUSTOM");
});

test("what the form sends passes the server's own brief rules, for every enabled category", () => {
  for (const c of categories.filter((x) => x.enabled)) {
    const { form } = applyCategory({ ...emptyForm(), prompt: "A brave rabbit" }, new Set(), c, styles);
    const parsed = briefSchema.safeParse(toBriefBody(form, c));
    assert.equal(parsed.success, true, `${c.key}: ${JSON.stringify(parsed.error?.issues)}`);
  }
});

test("custom sizes are converted to millimetres and options from another category are never sent", () => {
  assert.equal(toMm("6", "in"), 152.4);
  assert.equal(toMm("150", "mm"), 150);
  const form = { ...emptyForm(), prompt: "A brave rabbit", category: "STORYBOOK", pageSize: "CUSTOM", customW: "6", customH: "9", customUnit: "in", settings: { theme: "friendship", lineThickness: "thick" } };
  const body = toBriefBody(form, cat("STORYBOOK"));
  assert.deepEqual(body.customSize, { widthMm: 152.4, heightMm: 228.6 });
  assert.deepEqual(body.settings, { theme: "friendship" });
  assert.equal(briefSchema.safeParse(body).success, true);
});

test("a suggestion shows the server's settings with no price, and only ticked rows are applied", () => {
  const rec = { category: "STORYBOOK", subcategory: "friendship", title: "Zuri", subtitle: "A market tale", ageMin: 4, ageMax: 8, language: "en", pageCount: 32, size: "SQUARE_85", artStyle: "WATERCOLOR", palette: ["mint", "coral"], learningObjectives: [], additionalPages: [], rationale: "Because." };
  const rows = adviceRows(rec, [{ key: "SQUARE_85", label: "Square (8.5 x 8.5 in)" }], styles);
  assert.ok(rows.every((r) => !/\$|cost|price/i.test(`${r.label}${r.value}`)));
  assert.equal(rows.find((r) => r.key === "size").value, "Square (8.5 x 8.5 in)");
  const accepted = new Set(["category", "title", "pageCount"]);
  const { form, touched } = applyAdvice({ ...emptyForm(), totalPages: 24, title: "" }, rec, accepted, { categories: categories.filter((c) => c.enabled), styles });
  assert.equal(form.category, "STORYBOOK");
  assert.equal(form.title, "Zuri");
  assert.equal(form.totalPages, 32);
  assert.equal(form.pageSize, "A4", "the unticked size was not applied");
  assert.equal(form.subtitle, "");
  assert.deepEqual(touched, ["totalPages"]);
});
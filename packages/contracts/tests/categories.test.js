import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORIES,
  CATEGORY_KEYS,
  PAGE_TYPES,
  PAGE_SIZES,
  PAGE_SIZE_MM,
  PAGE_SIZE_LABEL,
  ART_STYLE_KEYS,
  ART_STYLES,
  STRATEGIES,
  CATEGORY_GROUPS,
  resolveCategoryKey,
  getCategory,
  strategyOf,
  briefSchema,
  pageDimensionsMm,
  resolveAdvice,
  checkBriefAgainstCategory,
} from "../src/index.js";

const BRIEF = {
  prompt: "Farm animals to colour",
  totalPages: 30,
  budgetUsd: 5,
  artDirection: { style: "bold line art" },
};

test("every category is complete and uses only known page types, groups, strategies and styles", () => {
  assert.equal(
    new Set(CATEGORY_KEYS).size,
    CATEGORY_KEYS.length,
    "no duplicate keys",
  );
  for (const c of CATEGORIES) {
    assert.ok(CATEGORY_GROUPS.includes(c.group), `${c.key} group`);
    assert.ok(STRATEGIES.includes(c.strategy), `${c.key} strategy`);
    assert.ok(
      c.pageTypes.every((t) => PAGE_TYPES.includes(t)),
      `${c.key} page types`,
    );
    assert.ok(
      c.pageTypes.includes("FRONT_COVER") && c.pageTypes.includes("BACK_COVER"),
      `${c.key} has covers`,
    );
    assert.ok(
      ART_STYLE_KEYS.includes(c.defaults.style),
      `${c.key} default style`,
    );
    assert.ok(PAGE_SIZES.includes(c.defaults.size), `${c.key} default size`);
    assert.ok(c.ageMin <= c.ageMax);
  }
});

test("names from the planning document resolve to the stored identifiers, and old ones are unchanged", () => {
  assert.equal(resolveCategoryKey("KIDS_COLORING_BOOK"), "COLORING_CHILD");
  assert.equal(resolveCategoryKey("ADULT_COLORING_BOOK"), "COLORING_ADULT");
  assert.equal(
    resolveCategoryKey("PERSONALIZED_STORYBOOK"),
    "PERSONALIZED_BOOK",
  );
  assert.equal(resolveCategoryKey("CURRICULUM_PACK"), "CURRICULUM_BUNDLE");
  assert.equal(resolveCategoryKey("WORD_PUZZLE_BOOK"), "WORD_PUZZLE");
  assert.equal(resolveCategoryKey("NONFICTION_BOOK"), "GENERAL_BOOK");
  for (const old of [
    "PRESCHOOL_WORKBOOK",
    "STORYBOOK",
    "BUSY_BOOK",
    "COLORING_CHILD",
    "GENERAL_BOOK",
  ])
    assert.equal(resolveCategoryKey(old), old);
  assert.equal(resolveCategoryKey("NOPE"), "NOPE");
  assert.equal(resolveCategoryKey("AUTO"), "AUTO");
  assert.equal(getCategory("KIDS_COLORING_BOOK").key, "COLORING_CHILD");
  assert.equal(strategyOf("BEDTIME_STORY"), "story");
});

test("only the built categories are switched on", () => {
  assert.deepEqual(
    CATEGORIES.filter((c) => c.enabled)
      .map((c) => c.key)
      .sort(),
    ["COLORING_ADULT", "COLORING_CHILD", "PRESCHOOL_WORKBOOK", "STORYBOOK"],
  );
});

test("a brief accepts an alias and stores the real identifier", () => {
  const brief = briefSchema.parse({ ...BRIEF, category: "KIDS_COLORING_BOOK" });
  assert.equal(brief.category, "COLORING_CHILD");
  assert.equal(briefSchema.parse({ ...BRIEF }).category, "AUTO");
  assert.equal(
    briefSchema.safeParse({ ...BRIEF, category: "MADE_UP" }).success,
    false,
  );
});

test("category options are checked: unknown names, wrong types, bad choices, and picture counts that cannot fit", () => {
  const ok = briefSchema.safeParse({
    ...BRIEF,
    category: "COLORING_CHILD",
    subcategory: "animals",
    settings: {
      lineThickness: "thick",
      illustrationCount: 13,
      singleSided: true,
    },
  });
  assert.equal(ok.success, true, JSON.stringify(ok.error?.issues));
  const bad = (extra) =>
    briefSchema.safeParse({ ...BRIEF, category: "COLORING_CHILD", ...extra });
  assert.equal(bad({ subcategory: "cooking" }).success, false);
  assert.equal(bad({ settings: { nonsense: 1 } }).success, false);
  assert.equal(bad({ settings: { lineThickness: "huge" } }).success, false);
  assert.equal(bad({ settings: { singleSided: "yes" } }).success, false);
  const tooMany = bad({ settings: { illustrationCount: 14 } });
  assert.equal(tooMany.success, false);
  assert.match(tooMany.error.issues[0].message, /do not fit in 30 pages/);
  assert.equal(
    bad({ settings: { illustrationCount: 27, singleSided: false } }).success,
    true,
    "two-sided printing needs no blank pages",
  );
  assert.equal(
    briefSchema.safeParse({
      ...BRIEF,
      category: "AUTO",
      settings: { anything: 1 },
    }).success,
    true,
    "nothing to check until the category is settled",
  );
});

test("page sizes: new formats, legacy sizes unchanged, custom size needs real numbers", () => {
  assert.deepEqual(pageDimensionsMm("A5"), { widthMm: 148, heightMm: 210 });
  assert.deepEqual(pageDimensionsMm("HALF_LETTER"), {
    widthMm: 139.7,
    heightMm: 215.9,
  });
  assert.deepEqual(pageDimensionsMm("PORTRAIT_9X12"), {
    widthMm: 228.6,
    heightMm: 304.8,
  });
  assert.deepEqual(pageDimensionsMm("LANDSCAPE_LETTER"), {
    widthMm: 279.4,
    heightMm: 215.9,
  });
  assert.deepEqual(
    pageDimensionsMm("SQUARE"),
    { widthMm: 210, heightMm: 210 },
    "legacy square is kept for old books",
  );
  assert.deepEqual(pageDimensionsMm("LANDSCAPE"), {
    widthMm: 297,
    heightMm: 210,
  });
  assert.deepEqual(
    pageDimensionsMm("CUSTOM", { widthMm: 150, heightMm: 200 }),
    { widthMm: 150, heightMm: 200 },
  );
  for (const k of PAGE_SIZES.filter((s) => s !== "CUSTOM"))
    assert.ok(PAGE_SIZE_MM[k] && PAGE_SIZE_LABEL[k], k);
  assert.equal(
    briefSchema.safeParse({ ...BRIEF, pageSize: "CUSTOM" }).success,
    false,
    "custom without a size",
  );
  assert.equal(
    briefSchema.safeParse({
      ...BRIEF,
      pageSize: "CUSTOM",
      customSize: { widthMm: 150, heightMm: 200 },
    }).success,
    true,
  );
  assert.equal(
    briefSchema.safeParse({
      ...BRIEF,
      pageSize: "CUSTOM",
      customSize: { widthMm: 10, heightMm: 200 },
    }).success,
    false,
    "too small",
  );
  assert.equal(
    briefSchema.safeParse({
      ...BRIEF,
      pageSize: "CUSTOM",
      customSize: { widthMm: 150, heightMm: 900 },
    }).success,
    false,
    "too big",
  );
});

test("advice is completed from the category defaults and stripped of anything outside the category", () => {
  const out = resolveAdvice({
    category: "STORYBOOK",
    subcategory: "made up",
    title: "Zuri",
    ageMin: 8,
    ageMax: 5,
    rationale: "Because.",
    additionalPages: ["PARENT_GUIDE", "STORY", "TRACING"],
    learningObjectives: [],
    palette: [],
  });
  assert.equal(out.subcategory, undefined);
  assert.equal(out.ageMin, 5);
  assert.equal(out.ageMax, 8);
  assert.equal(out.pageCount, 32);
  assert.equal(out.size, "SQUARE_85");
  assert.equal(out.artStyle, "WATERCOLOR");
  assert.deepEqual(
    out.additionalPages,
    ["STORY"],
    "only page types the category supports",
  );
  assert.equal(
    "cost" in out || "price" in out,
    false,
    "no price ever comes from the model",
  );
  assert.ok(ART_STYLES.length >= 14);
});

test("checkBriefAgainstCategory returns nothing for a consistent brief", () => {
  assert.deepEqual(
    checkBriefAgainstCategory({
      category: "STORYBOOK",
      totalPages: 20,
      settings: { wordsPerPage: 30 },
    }),
    [],
  );
});

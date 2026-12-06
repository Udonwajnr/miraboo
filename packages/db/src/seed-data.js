import { PAGE_SIZE_MM } from "@mirabo/contracts";

// Only categories whose generation has been tested are enabled. Everything else is
// registered (so the Studio can list it) but switched off until its adapter is proven.
const base = { promptVersion: "v1", version: 1 };

export const CATEGORY_REGISTRY = [
  { ...base, key: "PRESCHOOL_WORKBOOK", name: "Preschool workbook", priority: "launch", ageMin: 3, ageMax: 5, enabled: true, schemaKey: "preschoolWorkbook",
    pageTypes: ["FRONT_COVER", "TITLE", "COPYRIGHT", "TRACING", "COUNTING", "MATCHING", "COLORING", "PARENT_GUIDE", "ANSWER_KEY", "CERTIFICATE", "BACK_COVER"],
    rules: "Alphabet, phonics, handwriting, counting, shapes, colors, early math. Exercises and answer keys come from code, never from AI text." },
  { ...base, key: "BUSY_BOOK", name: "Busy book", priority: "launch", ageMin: 2, ageMax: 4, enabled: false, schemaKey: "busyBook",
    pageTypes: ["FRONT_COVER", "TITLE", "MATCHING", "ACTIVITY", "PARENT_GUIDE", "BACK_COVER"],
    rules: "Matching, sorting, cutouts. Include adult preparation and supervision instructions." },
  { ...base, key: "ACTIVITY_BOOK", name: "Activity book", priority: "high", ageMin: 4, ageMax: 7, enabled: false, schemaKey: "activityBook",
    pageTypes: ["FRONT_COVER", "TITLE", "ACTIVITY", "PUZZLE", "COLORING", "ANSWER_KEY", "BACK_COVER"],
    rules: "Mazes, dot-to-dot, drawing, puzzles. Verify every solution." },
  { ...base, key: "STORYBOOK", name: "Storybook", priority: "early expansion", ageMin: 4, ageMax: 7, enabled: true, schemaKey: "storybook",
    pageTypes: ["FRONT_COVER", "TITLE", "COPYRIGHT", "STORY", "ABOUT_AUTHOR", "BACK_COVER"],
    rules: "Coherent narrative and character consistency. Character sheets before scenes." },
  { ...base, key: "EMOTIONAL_LEARNING", name: "Emotional learning", priority: "expansion", ageMin: 3, ageMax: 7, enabled: false, schemaKey: "emotionalLearning",
    pageTypes: ["FRONT_COVER", "TITLE", "STORY", "PARENT_GUIDE", "BACK_COVER"],
    rules: "Supportive, non-clinical language with optional adult discussion prompts." },
  { ...base, key: "COLORING_CHILD", name: "Coloring book (children)", priority: "expansion", ageMin: 3, ageMax: 8, enabled: false, schemaKey: "coloringChild",
    pageTypes: ["FRONT_COVER", "COLORING", "BACK_COVER"],
    rules: "Simple original line art with large closed coloring areas." },
  { ...base, key: "COLORING_ADULT", name: "Coloring book (adults)", priority: "later", ageMin: 16, ageMax: 99, enabled: false, schemaKey: "coloringAdult",
    pageTypes: ["FRONT_COVER", "COLORING", "BACK_COVER"],
    rules: "Botanical, cozy scenes, mandalas, intricate original designs." },
  { ...base, key: "CURRICULUM_BUNDLE", name: "Curriculum pack", priority: "expansion", ageMin: 3, ageMax: 8, enabled: false, schemaKey: "curriculumBundle",
    pageTypes: ["FRONT_COVER", "TITLE", "PARENT_GUIDE", "ACTIVITY", "ANSWER_KEY", "CERTIFICATE", "BACK_COVER"],
    rules: "Weekly units, lesson plans, flashcards, assessments. Needs educator review." },
  { ...base, key: "PERSONALIZED_BOOK", name: "Personalized storybook", priority: "later", ageMin: 3, ageMax: 8, enabled: false, schemaKey: "personalizedBook",
    pageTypes: ["FRONT_COVER", "TITLE", "STORY", "BACK_COVER"],
    rules: "Approved names only. Reference photos need consent, private retention and deletion controls." },
  { ...base, key: "WORD_PUZZLE", name: "Word puzzles", priority: "later", ageMin: 6, ageMax: 99, enabled: false, schemaKey: "wordPuzzle",
    pageTypes: ["FRONT_COVER", "PUZZLE", "ANSWER_KEY", "BACK_COVER"],
    rules: "Word searches and crosswords from verified grids, with answer sheets." },
  { ...base, key: "GENERAL_BOOK", name: "General book", priority: "later", ageMin: 18, ageMax: 99, enabled: false, schemaKey: "generalBook",
    pageTypes: ["FRONT_COVER", "TITLE", "COPYRIGHT", "BACK_COVER"],
    rules: "Structured chapters with source verification and fact-checking." },
];

// Slots are in millimetres for A4. Other sizes reflow from these in Phase B2.
const A4 = PAGE_SIZE_MM.A4;
const text = (id, x, y, w, h, extra = {}) => ({ id, kind: "text", x, y, w, h, ...extra });
const image = (id, x, y, w, h) => ({ id, kind: "image", x, y, w, h });
const exercise = (id, x, y, w, h) => ({ id, kind: "vectorExercise", x, y, w, h });

const tpl = (key, name, categories, pageTypes, slots) => ({
  key,
  version: 1,
  name,
  categories,
  pageTypes,
  sizes: ["A4", "LETTER"],
  widthMm: A4.widthMm,
  heightMm: A4.heightMm,
  slots,
  rendererKey: "scene",
  overflow: "shrink-then-flag",
});

const ALL = CATEGORY_REGISTRY.map((c) => c.key);
const WORKBOOKS = ["PRESCHOOL_WORKBOOK", "BUSY_BOOK", "ACTIVITY_BOOK"];

export const TEMPLATE_REGISTRY = [
  tpl("cover_front", "Front cover", ALL, ["FRONT_COVER"], [image("art", 0, 0, 210, 297), text("title", 15, 200, 180, 40, { role: "title" }), text("subtitle", 15, 245, 180, 20, { role: "subtitle" }), text("age", 15, 272, 180, 12, { role: "age" })]),
  tpl("cover_back", "Back cover", ALL, ["BACK_COVER"], [image("art", 0, 0, 210, 297), text("summary", 25, 60, 160, 100, { role: "summary" }), text("guidance", 25, 250, 160, 30, { role: "license" })]),
  tpl("title_copyright", "Title and copyright", ALL, ["TITLE", "COPYRIGHT"], [text("title", 20, 60, 170, 40, { role: "title" }), text("copyright", 20, 220, 170, 50, { role: "copyright" })]),
  tpl("story_image_top", "Story, image on top", ["STORYBOOK", "EMOTIONAL_LEARNING", "PERSONALIZED_BOOK"], ["STORY"], [image("art", 10, 10, 190, 170), text("text", 15, 190, 180, 60, { role: "body" })]),
  tpl("story_full_page", "Story, full page art", ["STORYBOOK", "EMOTIONAL_LEARNING", "PERSONALIZED_BOOK"], ["STORY"], [image("art", 0, 0, 210, 297), text("text", 20, 225, 170, 55, { role: "body" })]),
  tpl("story_text_only", "Story, text only", ["STORYBOOK", "EMOTIONAL_LEARNING"], ["STORY"], [text("text", 20, 40, 170, 200, { role: "body" })]),
  tpl("tracing", "Tracing", WORKBOOKS, ["TRACING"], [text("instruction", 15, 15, 180, 20, { role: "instruction" }), exercise("tracing", 15, 45, 180, 200)]),
  tpl("counting", "Counting", WORKBOOKS, ["COUNTING"], [text("instruction", 15, 15, 180, 20, { role: "instruction" }), exercise("counting", 15, 45, 180, 200)]),
  tpl("matching", "Matching", WORKBOOKS, ["MATCHING"], [text("instruction", 15, 15, 180, 20, { role: "instruction" }), exercise("matching", 15, 45, 180, 200)]),
  tpl("maze", "Maze", ["ACTIVITY_BOOK", "BUSY_BOOK", "CURRICULUM_BUNDLE"], ["ACTIVITY", "PUZZLE"], [text("instruction", 15, 15, 180, 20, { role: "instruction" }), exercise("maze", 15, 45, 180, 235)]),
  tpl("coloring", "Coloring", ["COLORING_CHILD", "COLORING_ADULT", "PRESCHOOL_WORKBOOK", "ACTIVITY_BOOK"], ["COLORING"], [image("art", 10, 10, 190, 277)]),
  tpl("parent_guide", "Parent and teacher guide", ALL, ["PARENT_GUIDE"], [text("heading", 20, 20, 170, 20, { role: "heading" }), text("body", 20, 50, 170, 220, { role: "body" })]),
  tpl("answer_key", "Answer key", WORKBOOKS.concat(["WORD_PUZZLE", "CURRICULUM_BUNDLE"]), ["ANSWER_KEY"], [text("heading", 20, 20, 170, 20, { role: "heading" }), exercise("answers", 20, 50, 170, 220)]),
  tpl("certificate", "Certificate", ["PRESCHOOL_WORKBOOK", "CURRICULUM_BUNDLE"], ["CERTIFICATE"], [text("heading", 25, 60, 160, 30, { role: "heading" }), text("name", 25, 120, 160, 20, { role: "name" })]),
];

// Brand kit from the V3 spec. Font licenses still need verifying before commercial use.
export const DEFAULT_THEME = {
  key: "mirabo-default",
  version: 1,
  name: "Mirabo brand kit",
  tokens: {
    colors: { emerald: "#2C9B76", sunshine: "#FFCB57", coral: "#F18B83", sky: "#80B7E5", lavender: "#A997D5", pageBackground: "#FFF9E8" },
    fonts: { ui: "DM Sans", childHeading: "Fredoka", instructions: "Nunito", story: "Lora", adultTitle: "Playfair Display" },
    tagline: "Create and Dream",
  },
};

const word = (id, order, type, text, y = 40) => ({
  id,
  order,
  type,
  revision: 1,
  content: { text },
  scene: {
    widthMm: A4.widthMm,
    heightMm: A4.heightMm,
    background: DEFAULT_THEME.tokens.colors.pageBackground,
    elements: [
      { id: `${id}-txt`, type: "text", text, x: 15, y, w: 180, h: 40, fontFamily: "Lora", fontSizePt: 18, align: "center", lineHeight: 1.4, zIndex: 1 },
    ],
  },
});

/** The four-page Milo fixture used to prove the pipeline: cover, two story pages, back cover. Text only until art exists. */
export function buildDemoPages() {
  return [
    word("p01", 1, "FRONT_COVER", "Milo and the Little Light", 120),
    word("p02", 2, "STORY", "Milo held his little lantern."),
    word("p03", 3, "STORY", "“The dark isn’t so scary when we have a little light,” said Luna."),
    word("p04", 4, "BACK_COVER", "A gentle bedtime story about finding courage.", 100),
  ];
}

export const DEMO_BRIEF = {
  prompt: "A rabbit discovers courage at bedtime",
  title: "Milo and the Little Light",
  category: "STORYBOOK",
  ageMin: 4,
  ageMax: 7,
  language: "en",
  locale: "en-US",
  totalPages: 4,
  pageSize: "A4",
  colorMode: "full",
  mode: "automatic",
  artDirection: { style: "watercolor", palette: "woodland" },
  budgetUsd: 5,
  referenceAssetIds: [],
};

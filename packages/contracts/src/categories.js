// The one list of book categories. The API, the validation, the worker, the layout engine and
// the Studio all read it from here. Never keep a second list somewhere else.
//
// Identifiers already stored in the database stay as they are. Names used in planning documents
// are aliases: resolveCategoryKey("KIDS_COLORING_BOOK") gives "COLORING_CHILD".

export const CATEGORY_GROUPS = [
  "Learning",
  "Stories",
  "Coloring",
  "Activities",
  "Teacher Resources",
  "General Books",
];

/** The way a category is written and drawn. Categories with the same strategy share one engine. */
export const STRATEGIES = [
  "story",
  "exercise",
  "coloring",
  "curriculum",
  "puzzle",
  "nonfiction",
];

const select = (key, label, choices, def, help) => ({
  key,
  label,
  type: "select",
  choices,
  default: def,
  help,
});
const number = (key, label, min, max, def, help) => ({
  key,
  label,
  type: "number",
  min,
  max,
  default: def,
  help,
});
const text = (key, label, help) => ({
  key,
  label,
  type: "text",
  maxLength: 200,
  default: "",
  help,
});
const bool = (key, label, def, help) => ({
  key,
  label,
  type: "boolean",
  default: def,
  help,
});

const STORY_OPTIONS = [
  text("theme", "Theme", "For example: friendship, a first day at school"),
  text(
    "characters",
    "Character names and descriptions",
    "One line each, for example: Zuri, a seven year old girl with braids",
  ),
  select(
    "narrativeVoice",
    "Narrative voice",
    ["third person", "first person", "rhyming"],
    "third person",
  ),
  text("lesson", "Lesson or moral", "Leave empty if the story needs none"),
  number(
    "wordsPerPage",
    "Words per page",
    5,
    150,
    40,
    "Shorter for younger children",
  ),
];

const COLORING_OPTIONS = [
  text("theme", "Theme", "For example: farm animals, space, cozy cottages"),
  select(
    "complexity",
    "How detailed",
    ["very simple", "simple", "medium", "detailed", "intricate"],
    "simple",
  ),
  select(
    "lineThickness",
    "Line thickness",
    ["thick", "medium", "fine"],
    "thick",
  ),
  select(
    "backgroundDetail",
    "Background",
    ["none", "light", "full scene"],
    "light",
  ),
  number(
    "illustrationCount",
    "Number of pictures to colour",
    1,
    297,
    24,
    "Not the same as the page count. With one-sided printing every picture also needs a blank page behind it.",
  ),
  bool(
    "singleSided",
    "Print on one side only",
    true,
    "Leaves the back of every picture blank so markers do not show through.",
  ),
  bool("blackAndWhite", "Black and white pictures", true),
];

const WORKBOOK_OPTIONS = [
  text(
    "learningObjectives",
    "What should the child learn",
    "For example: recognise numbers 1 to 20",
  ),
  select(
    "educationalLevel",
    "Level",
    ["toddler", "preschool", "kindergarten", "grade 1"],
    "preschool",
  ),
  select(
    "difficultyProgression",
    "How fast it gets harder",
    ["gentle", "steady", "fast"],
    "gentle",
  ),
  bool("answerKey", "Include an answer key", true),
  bool("parentGuide", "Include a parent guide", true),
  select("tracingFont", "Tracing letters", ["dotted", "outline"], "dotted"),
];

const BUSY_OPTIONS = [
  select(
    "matchingDifficulty",
    "Matching difficulty",
    ["easy", "medium", "hard"],
    "easy",
  ),
  bool("cutOuts", "Include cut-out pieces", true),
  bool(
    "reusablePages",
    "Made to be reused",
    true,
    "Pages work with velcro dots or a laminator.",
  ),
  bool("assemblyNotes", "Include assembly and laminating notes", true),
];

const CURRICULUM_OPTIONS = [
  text("grade", "Grade or level"),
  text("subject", "Subject"),
  number("unitCount", "Number of units", 1, 52, 4),
  number("lessonMinutes", "Lesson length in minutes", 5, 180, 30),
  bool("assessments", "Include assessments", true),
];

const NONFICTION_OPTIONS = [
  number("chapterCount", "Number of chapters", 1, 40, 8),
  select(
    "readingLevel",
    "Reading level",
    ["easy", "general", "advanced"],
    "general",
  ),
  text("audienceNote", "Who is it for"),
];

const PUZZLE_OPTIONS = [
  select(
    "puzzleTypes",
    "Puzzle type",
    ["word search", "crossword", "word scramble", "mixed"],
    "word search",
  ),
  select("difficulty", "Difficulty", ["easy", "medium", "hard"], "easy"),
  bool("answerKey", "Include an answer key", true),
];

const make = (key, o) => ({
  aliases: [],
  subcategories: [],
  options: [],
  qualityRules: [],
  enabled: false,
  priority: "later",
  schemaKey: key.toLowerCase(),
  ...o,
  key,
});

/** In Studio order. Only a category with a tested engine is enabled. */
export const CATEGORIES = [
  make("PRESCHOOL_WORKBOOK", {
    label: "Preschool workbook",
    group: "Learning",
    family: "WORKBOOK",
    strategy: "exercise",
    enabled: true,
    priority: "launch",
    description:
      "Alphabet, numbers, shapes and colours with tracing, counting and matching pages.",
    subcategories: ["alphabet", "numbers", "shapes", "colors", "mixed"],
    ageMin: 3,
    ageMax: 5,
    defaults: { pageCount: 40, size: "LETTER", style: "FLAT_EDUCATIONAL" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "COPYRIGHT",
      "TRACING",
      "COUNTING",
      "MATCHING",
      "COLORING",
      "PARENT_GUIDE",
      "ANSWER_KEY",
      "CERTIFICATE",
      "BACK_COVER",
    ],
    options: WORKBOOK_OPTIONS,
    rules:
      "Alphabet, phonics, handwriting, counting, shapes, colors, early math. Exercises and answer keys come from code, never from AI text.",
    qualityRules: ["exercisesValid", "answerKeys", "safeMargins"],
  }),
  make("HANDWRITING_WORKBOOK", {
    label: "Handwriting workbook",
    group: "Learning",
    family: "WORKBOOK",
    strategy: "exercise",
    description: "Letter and number formation with tracing lines.",
    subcategories: ["uppercase", "lowercase", "numbers", "names"],
    ageMin: 3,
    ageMax: 7,
    defaults: { pageCount: 50, size: "LETTER", style: "FLAT_EDUCATIONAL" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "TRACING",
      "PARENT_GUIDE",
      "CERTIFICATE",
      "BACK_COVER",
    ],
    options: WORKBOOK_OPTIONS,
    rules: "Precise letter shapes drawn by code. Progressive practice.",
  }),
  make("MATH_WORKBOOK", {
    label: "Math workbook",
    group: "Learning",
    family: "WORKBOOK",
    strategy: "exercise",
    description: "Counting, number sense and early arithmetic.",
    subcategories: [
      "counting",
      "numbers",
      "addition",
      "subtraction",
      "shapes",
      "patterns",
    ],
    ageMin: 3,
    ageMax: 12,
    defaults: { pageCount: 50, size: "LETTER", style: "FLAT_EDUCATIONAL" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "COUNTING",
      "MATCHING",
      "ACTIVITY",
      "PARENT_GUIDE",
      "ANSWER_KEY",
      "CERTIFICATE",
      "BACK_COVER",
    ],
    options: WORKBOOK_OPTIONS,
    rules: "Every equation and answer comes from code, never from AI text.",
  }),
  make("PHONICS_WORKBOOK", {
    label: "Phonics and reading",
    group: "Learning",
    family: "WORKBOOK",
    strategy: "exercise",
    description: "Letter sounds, blending and first words.",
    subcategories: ["letter sounds", "blending", "sight words", "rhymes"],
    ageMin: 3,
    ageMax: 8,
    defaults: { pageCount: 50, size: "LETTER", style: "FLAT_EDUCATIONAL" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "TRACING",
      "MATCHING",
      "ACTIVITY",
      "PARENT_GUIDE",
      "ANSWER_KEY",
      "BACK_COVER",
    ],
    options: WORKBOOK_OPTIONS,
    rules:
      "Accurate vocabulary and sounds. Parent guide explains how to say each sound.",
  }),
  make("EMOTIONAL_LEARNING", {
    label: "Social-emotional learning",
    group: "Learning",
    family: "STORY",
    strategy: "story",
    description:
      "Original stories and feelings activities with questions to talk about.",
    subcategories: [
      "courage",
      "kindness",
      "frustration",
      "confidence",
      "sharing",
    ],
    ageMin: 3,
    ageMax: 12,
    defaults: { pageCount: 32, size: "SQUARE_85", style: "PASTEL_CARTOON" },
    pageTypes: ["FRONT_COVER", "TITLE", "STORY", "PARENT_GUIDE", "BACK_COVER"],
    options: STORY_OPTIONS,
    rules:
      "Supportive, non-clinical language with optional adult discussion prompts.",
  }),

  make("STORYBOOK", {
    label: "Children's storybook",
    group: "Stories",
    family: "STORY",
    strategy: "story",
    enabled: true,
    priority: "early expansion",
    description: "An original illustrated story with consistent characters.",
    subcategories: ["adventure", "friendship", "fantasy", "animals", "family"],
    ageMin: 3,
    ageMax: 12,
    defaults: { pageCount: 32, size: "SQUARE_85", style: "WATERCOLOR" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "COPYRIGHT",
      "STORY",
      "ABOUT_AUTHOR",
      "BACK_COVER",
    ],
    options: STORY_OPTIONS,
    rules:
      "Coherent narrative and character consistency. Character sheets before scenes.",
    qualityRules: ["characterConsistency", "textFits", "safeMargins"],
  }),
  make("BEDTIME_STORY", {
    label: "Bedtime storybook",
    group: "Stories",
    family: "STORY",
    strategy: "story",
    description: "Gentle stories with calm pacing for the end of the day.",
    subcategories: ["gentle animals", "dreams", "night sky", "family"],
    ageMin: 3,
    ageMax: 8,
    defaults: { pageCount: 32, size: "SQUARE_85", style: "PASTEL_CARTOON" },
    pageTypes: ["FRONT_COVER", "TITLE", "COPYRIGHT", "STORY", "BACK_COVER"],
    options: STORY_OPTIONS,
    rules: "Gentle pacing, soft ending, nothing frightening.",
  }),
  make("MORAL_STORY", {
    label: "Moral storybook",
    group: "Stories",
    family: "STORY",
    strategy: "story",
    description:
      "Stories built around one clear lesson, told without preaching.",
    subcategories: [
      "honesty",
      "perseverance",
      "kindness",
      "sharing",
      "respect",
    ],
    ageMin: 4,
    ageMax: 10,
    defaults: { pageCount: 32, size: "SQUARE_85", style: "STORYBOOK_FANTASY" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "COPYRIGHT",
      "STORY",
      "PARENT_GUIDE",
      "BACK_COVER",
    ],
    options: STORY_OPTIONS,
    rules:
      "The lesson comes from what happens, not from a lecture. Nothing frightening.",
  }),
  make("PERSONALIZED_BOOK", {
    label: "Personalized storybook",
    group: "Stories",
    family: "STORY",
    strategy: "story",
    aliases: ["PERSONALIZED_STORYBOOK"],
    description:
      "A story starring the child, from an approved name and description.",
    subcategories: ["adventure", "birthday", "bedtime"],
    ageMin: 3,
    ageMax: 10,
    defaults: { pageCount: 32, size: "SQUARE_85", style: "WATERCOLOR" },
    pageTypes: ["FRONT_COVER", "TITLE", "STORY", "BACK_COVER"],
    options: STORY_OPTIONS,
    rules:
      "Approved names only. Reference photos need consent, private retention and deletion controls.",
  }),

  make("COLORING_CHILD", {
    label: "Children's coloring book",
    group: "Coloring",
    family: "COLORING",
    strategy: "coloring",
    enabled: true,
    priority: "expansion",
    aliases: ["KIDS_COLORING_BOOK"],
    description: "Bold, simple outlines with large spaces to colour.",
    subcategories: [
      "animals",
      "dinosaurs",
      "vehicles",
      "space",
      "nature",
      "seasonal",
      "food",
    ],
    ageMin: 3,
    ageMax: 10,
    defaults: { pageCount: 52, size: "LETTER", style: "BOLD_EASY_COLORING" },
    pageTypes: ["FRONT_COVER", "COPYRIGHT", "COLORING", "BLANK", "BACK_COVER"],
    options: COLORING_OPTIONS,
    rules:
      "Simple original line art with large closed coloring areas. White background, no shading, no lettering in the picture.",
    qualityRules: ["cleanOutlines", "safeMargins", "noDuplicates"],
  }),
  make("COLORING_ADULT", {
    label: "Adult coloring book",
    group: "Coloring",
    family: "COLORING",
    strategy: "coloring",
    enabled: true,
    aliases: ["ADULT_COLORING_BOOK"],
    description: "Detailed botanical, geometric and cozy designs.",
    subcategories: [
      "mandalas",
      "botanical",
      "cozy homes",
      "nature",
      "seasonal",
    ],
    ageMin: 18,
    ageMax: 99,
    defaults: { pageCount: 52, size: "LETTER", style: "INTRICATE_ADULT" },
    pageTypes: ["FRONT_COVER", "COPYRIGHT", "COLORING", "BLANK", "BACK_COVER"],
    options: COLORING_OPTIONS.map((o) =>
      o.key === "complexity"
        ? { ...o, default: "detailed" }
        : o.key === "lineThickness"
          ? { ...o, default: "fine" }
          : o,
    ),
    rules:
      "Botanical, cozy scenes, mandalas, intricate original designs. No large solid black areas.",
    qualityRules: ["cleanOutlines", "safeMargins", "noDuplicates"],
  }),

  make("BUSY_BOOK", {
    label: "Toddler busy book",
    group: "Activities",
    family: "ACTIVITY",
    strategy: "exercise",
    priority: "launch",
    description:
      "Matching, sorting and routine pages for the youngest children.",
    subcategories: ["matching", "sorting", "routines", "shapes"],
    ageMin: 2,
    ageMax: 5,
    defaults: { pageCount: 40, size: "LETTER", style: "FLAT_EDUCATIONAL" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "MATCHING",
      "ACTIVITY",
      "PARENT_GUIDE",
      "BACK_COVER",
    ],
    options: BUSY_OPTIONS,
    rules:
      "Matching, sorting, cutouts. Include adult preparation and supervision instructions.",
  }),
  make("ACTIVITY_BOOK", {
    label: "Educational activity book",
    group: "Activities",
    family: "ACTIVITY",
    strategy: "exercise",
    priority: "high",
    description: "Mazes, puzzles, dot-to-dot and drawing pages.",
    subcategories: ["mazes", "puzzles", "dot-to-dot", "drawing", "mixed"],
    ageMin: 3,
    ageMax: 10,
    defaults: { pageCount: 50, size: "LETTER", style: "FLAT_EDUCATIONAL" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "ACTIVITY",
      "PUZZLE",
      "COLORING",
      "ANSWER_KEY",
      "BACK_COVER",
    ],
    options: WORKBOOK_OPTIONS,
    rules: "Mazes, dot-to-dot, drawing, puzzles. Verify every solution.",
  }),
  make("WORD_PUZZLE", {
    label: "Word puzzles",
    group: "Activities",
    family: "PUZZLE",
    strategy: "puzzle",
    aliases: ["WORD_PUZZLE_BOOK"],
    description: "Word searches, crosswords and scrambles with answer sheets.",
    subcategories: ["word search", "crossword", "word scramble"],
    ageMin: 6,
    ageMax: 99,
    defaults: { pageCount: 60, size: "LETTER", style: "MINIMALIST" },
    pageTypes: ["FRONT_COVER", "PUZZLE", "ANSWER_KEY", "BACK_COVER"],
    options: PUZZLE_OPTIONS,
    rules:
      "Word searches and crosswords from verified grids, with answer sheets.",
  }),

  make("CURRICULUM_BUNDLE", {
    label: "Homeschool curriculum pack",
    group: "Teacher Resources",
    family: "CURRICULUM",
    strategy: "curriculum",
    priority: "expansion",
    aliases: ["CURRICULUM_PACK"],
    description: "Themed units with lesson plans, activities and assessments.",
    subcategories: ["weekly lessons", "homeschool", "kindergarten"],
    ageMin: 3,
    ageMax: 12,
    defaults: { pageCount: 80, size: "LETTER", style: "FLAT_EDUCATIONAL" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "PARENT_GUIDE",
      "ACTIVITY",
      "ANSWER_KEY",
      "CERTIFICATE",
      "BACK_COVER",
    ],
    options: CURRICULUM_OPTIONS,
    rules:
      "Weekly units, lesson plans, flashcards, assessments. Needs educator review.",
  }),
  make("TEACHER_RESOURCE", {
    label: "Teacher resources",
    group: "Teacher Resources",
    family: "CURRICULUM",
    strategy: "curriculum",
    description: "Classroom printables, planners and assessment sheets.",
    subcategories: ["printables", "planners", "assessments"],
    ageMin: 3,
    ageMax: 12,
    defaults: { pageCount: 40, size: "LETTER", style: "MINIMALIST" },
    pageTypes: [
      "FRONT_COVER",
      "TITLE",
      "PARENT_GUIDE",
      "ACTIVITY",
      "ANSWER_KEY",
      "BACK_COVER",
    ],
    options: CURRICULUM_OPTIONS,
    rules: "Clear instructions and materials lists. Needs educator review.",
  }),

  make("PARENTING_GUIDE", {
    label: "Parenting and fatherhood",
    group: "General Books",
    family: "NONFICTION",
    strategy: "nonfiction",
    description: "Practical guides for parents, with chapters and summaries.",
    subcategories: ["fatherhood", "family relationships", "daily routines"],
    ageMin: 18,
    ageMax: 99,
    defaults: { pageCount: 120, size: "KDP_8X10", style: "MINIMALIST" },
    pageTypes: ["FRONT_COVER", "TITLE", "COPYRIGHT", "BACK_COVER"],
    options: NONFICTION_OPTIONS,
    rules:
      "Substantive chapters. Flag facts that need checking. No invented sources.",
  }),
  make("GENERAL_BOOK", {
    label: "General nonfiction",
    group: "General Books",
    family: "NONFICTION",
    strategy: "nonfiction",
    aliases: ["NONFICTION_BOOK"],
    description: "A structured nonfiction book with chapters.",
    subcategories: [],
    ageMin: 18,
    ageMax: 99,
    defaults: { pageCount: 120, size: "KDP_8X10", style: "MINIMALIST" },
    pageTypes: ["FRONT_COVER", "TITLE", "COPYRIGHT", "BACK_COVER"],
    options: NONFICTION_OPTIONS,
    rules: "Structured chapters with source verification and fact-checking.",
  }),
];

export const CATEGORY_LIST = CATEGORIES;
export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);

const ALIAS = new Map(
  CATEGORIES.flatMap((c) => c.aliases.map((a) => [a, c.key])),
);

/** Turns any known name for a category into the stored identifier. Unknown names come back unchanged. */
export const resolveCategoryKey = (id) =>
  CATEGORY_KEYS.includes(id) ? id : (ALIAS.get(id) ?? id);
export const getCategory = (id) =>
  CATEGORIES.find((c) => c.key === resolveCategoryKey(id)) ?? null;
export const strategyOf = (id) => getCategory(id)?.strategy ?? null;
export const categoriesWithStrategy = (strategy) =>
  CATEGORIES.filter((c) => c.strategy === strategy).map((c) => c.key);

// ---- Art styles --------------------------------------------------------------------------------

const ALL_STRATEGIES = STRATEGIES;
const art = (
  key,
  label,
  prompt,
  palette,
  lineComplexity,
  strategies,
  negative = "text, lettering, watermarks, logos",
) => ({ key, label, prompt, palette, lineComplexity, strategies, negative });

export const ART_STYLES = [
  art(
    "WATERCOLOR",
    "Watercolor",
    "soft watercolour illustration, gentle washes, visible paper texture, warm light",
    "warm pastels",
    "low",
    ["story", "exercise", "nonfiction"],
  ),
  art(
    "GOUACHE",
    "Gouache",
    "opaque gouache painting, flat matte colours, soft edges",
    "earthy warm",
    "low",
    ["story", "nonfiction"],
  ),
  art(
    "CARTOON_3D",
    "3D cartoon",
    "friendly 3D cartoon render, rounded shapes, soft studio lighting",
    "bright",
    "none",
    ["story", "exercise"],
  ),
  art(
    "STORYBOOK_FANTASY",
    "Storybook fantasy",
    "classic storybook fantasy illustration, rich detail, glowing light",
    "deep jewel tones",
    "medium",
    ["story"],
  ),
  art(
    "FLAT_EDUCATIONAL",
    "Flat educational",
    "clean flat vector illustration, simple shapes, bright solid colours, plain background",
    "mint, yellow, coral, sky blue",
    "low",
    ["exercise", "curriculum", "puzzle"],
  ),
  art(
    "PASTEL_CARTOON",
    "Pastel cartoon",
    "cute pastel cartoon, round friendly characters, soft colours",
    "pastel",
    "low",
    ["story", "exercise"],
  ),
  art(
    "MONTESSORI",
    "Montessori inspired",
    "calm realistic illustration, natural colours, uncluttered, single subject",
    "natural neutrals",
    "low",
    ["exercise", "story", "curriculum"],
  ),
  art(
    "LINE_ART_BW",
    "Black and white line art",
    "clean black outline drawing on a pure white background, no shading, no grey fill",
    "black and white",
    "medium",
    ["coloring", "exercise"],
    "colour, shading, grey tones, text, lettering",
  ),
  art(
    "BOLD_EASY_COLORING",
    "Bold and easy coloring",
    "bold thick black outlines, large closed shapes, very simple, white background, no shading",
    "black and white",
    "low",
    ["coloring"],
    "colour, shading, grey tones, tiny details, text, lettering",
  ),
  art(
    "INTRICATE_ADULT",
    "Intricate adult coloring",
    "intricate fine line art, detailed patterns, balanced composition, white background, no solid black areas",
    "black and white",
    "high",
    ["coloring"],
    "colour, shading, grey tones, large solid black areas, text, lettering",
  ),
  art(
    "BOTANICAL",
    "Botanical",
    "botanical illustration, delicate leaves and flowers, natural proportions",
    "greens and florals",
    "medium",
    ["coloring", "nonfiction", "story"],
  ),
  art(
    "MINIMALIST",
    "Minimalist",
    "minimalist illustration, few shapes, generous empty space, limited palette",
    "two or three colours",
    "low",
    ALL_STRATEGIES,
  ),
  art(
    "REALISTIC",
    "Realistic",
    "realistic illustration, accurate proportions, natural light",
    "natural",
    "high",
    ["nonfiction", "curriculum", "story"],
  ),
  art("CUSTOM", "Custom", "", "", "medium", ALL_STRATEGIES),
];
export const ART_STYLE_KEYS = ART_STYLES.map((s) => s.key);

// ---- Coloring books -----------------------------------------------------------------------------

/** Pages left for pictures after the front cover, the copyright page and the back cover. */
export const coloringRoom = (totalPages) => Math.max(0, totalPages - 3);

/**
 * The page types of a coloring book, in order. Worked out here, never by the model, so the page
 * count is always right: cover, copyright page, then each picture (with a blank page behind it
 * for one-sided printing), then spare blank pages, then the back cover.
 */
export function coloringPlan(brief) {
  const total = brief.totalPages;
  if (total <= 2) return ["FRONT_COVER", "BACK_COVER"].slice(0, total);
  const room = coloringRoom(total);
  const sided = brief.settings?.singleSided ?? true;
  const wanted =
    typeof brief.settings?.illustrationCount === "number"
      ? brief.settings.illustrationCount
      : sided
        ? Math.floor(room / 2)
        : room;
  const pictures = Math.max(
    0,
    Math.min(wanted, sided ? Math.floor(room / 2) : room),
  );
  const body = [];
  for (let i = 0; i < pictures; i++) {
    body.push("COLORING");
    if (sided) body.push("BLANK");
  }
  while (body.length < room) body.push("BLANK");
  return ["FRONT_COVER", "COPYRIGHT", ...body, "BACK_COVER"];
}

/** How many pictures the model will be asked to draw for a book. Blank pages cost nothing. */
export function plannedImageCalls(brief) {
  if (strategyOf(brief.category) === "coloring")
    return coloringPlan(brief).filter(
      (t) => t === "COLORING" || t === "FRONT_COVER" || t === "BACK_COVER",
    ).length;
  return brief.totalPages + 4; // one per page plus a few character sheets
}

const THICKNESS = {
  thick: "very thick, bold black outlines, easy for small hands",
  medium: "medium black outlines",
  fine: "fine, delicate black outlines",
};
const DETAIL = {
  "very simple": "one very simple shape with large open areas",
  simple: "simple shapes with large open areas",
  medium: "a moderate amount of detail",
  detailed: "detailed patterns and small areas",
  intricate: "intricate, fine patterns in many small areas",
};
const BACKGROUND = {
  none: "no background at all, only the subject on plain white",
  light: "a few simple background shapes",
  "full scene": "a full scene with a simple background",
};

/** The drawing rules for one coloring page, from the founder's options. */
export function coloringRules(settings = {}) {
  const parts = [
    "A black and white coloring book page. Clean black outline drawing on a pure white background.",
    THICKNESS[settings.lineThickness] ?? THICKNESS.thick,
    DETAIL[settings.complexity] ?? DETAIL.simple,
    BACKGROUND[settings.backgroundDetail] ?? BACKGROUND.light,
    "Every shape is closed so it can be coloured in. One main subject, centred, with a clear margin around it.",
    "No shading, no grey, no filled black areas, no colour, no text, no letters, no numbers, no watermark.",
  ];
  return parts.join(" ");
}

/** What the quality check says about a cleaned picture (see cleanLineArt in the ai package for the measurements). Returns a list of { code, severity, message }. */
export function judgeLineArt(metrics) {
  if (!metrics) return [];
  const out = [];
  if (metrics.darkRatio < 0.005)
    out.push({
      code: "PICTURE_EMPTY",
      severity: "CRITICAL",
      message: "The picture is almost empty, with hardly any lines.",
    });
  if (metrics.greyRatio > 0.12)
    out.push({
      code: "PICTURE_SHADED",
      severity: "WARNING",
      message:
        "The picture has shading or grey tones. A coloring page should be plain black lines on white.",
    });
  if (metrics.darkRatio > 0.35)
    out.push({
      code: "PICTURE_TOO_DARK",
      severity: "WARNING",
      message:
        "The picture has large solid black areas, which cannot be coloured in and waste ink.",
    });
  return out;
}

// ---- Checking a brief against its category ---------------------------------------------------

/**
 * Category rules that a plain schema cannot say. Returns a list of { path, message }.
 * Empty list means the brief is consistent. The category must already be a real key or "AUTO".
 */
export function checkBriefAgainstCategory(brief) {
  const issues = [];
  const category = getCategory(brief.category);
  if (!category) return issues; // AUTO: nothing to check until it is resolved

  if (
    brief.subcategory &&
    category.subcategories.length &&
    !category.subcategories.includes(brief.subcategory)
  ) {
    issues.push({
      path: "subcategory",
      message: `"${brief.subcategory}" is not a ${category.label.toLowerCase()} subcategory. Choose one of: ${category.subcategories.join(", ")}.`,
    });
  }

  const defs = new Map(category.options.map((o) => [o.key, o]));
  for (const [key, value] of Object.entries(brief.settings ?? {})) {
    const def = defs.get(key);
    if (!def) {
      issues.push({
        path: `settings.${key}`,
        message: `"${key}" is not an option for ${category.label.toLowerCase()}.`,
      });
      continue;
    }
    if (
      def.type === "number" &&
      (typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < def.min ||
        value > def.max)
    ) {
      issues.push({
        path: `settings.${key}`,
        message: `${def.label} must be a number from ${def.min} to ${def.max}.`,
      });
    } else if (def.type === "select" && !def.choices.includes(value)) {
      issues.push({
        path: `settings.${key}`,
        message: `${def.label} must be one of: ${def.choices.join(", ")}.`,
      });
    } else if (def.type === "boolean" && typeof value !== "boolean") {
      issues.push({
        path: `settings.${key}`,
        message: `${def.label} must be yes or no.`,
      });
    } else if (
      def.type === "text" &&
      (typeof value !== "string" || value.length > def.maxLength)
    ) {
      issues.push({
        path: `settings.${key}`,
        message: `${def.label} must be text up to ${def.maxLength} characters.`,
      });
    }
  }

  // The page count is every page in the PDF. The picture count is only the pages that carry a picture.
  const pictures = brief.settings?.illustrationCount;
  if (typeof pictures === "number" && category.strategy === "coloring") {
    const room = coloringRoom(brief.totalPages);
    const sided = brief.settings?.singleSided ?? true;
    const most = sided ? Math.floor(room / 2) : room;
    if (pictures > most) {
      issues.push({
        path: "settings.illustrationCount",
        message: `${pictures} pictures do not fit in ${brief.totalPages} pages${sided ? " when every picture has a blank page behind it" : ""}. The covers and the copyright page use 3 pages, so the most is ${Math.max(0, most)}.`,
      });
    }
  } else if (typeof pictures === "number" && pictures > brief.totalPages - 2) {
    issues.push({
      path: "settings.illustrationCount",
      message: `${pictures} pictures do not fit in ${brief.totalPages} pages. The two covers use 2 pages, so the most is ${Math.max(0, brief.totalPages - 2)}.`,
    });
  }
  return issues;
}

/** Fills the category's option defaults for anything the founder left out. */
export const settingsWithDefaults = (categoryKey, settings = {}) => {
  const category = getCategory(categoryKey);
  if (!category) return { ...settings };
  return {
    ...Object.fromEntries(category.options.map((o) => [o.key, o.default])),
    ...settings,
  };
};

/**
 * Turns the advisor's answer into settings the Studio can use. Anything the model left out comes
 * from the category's own defaults, and anything outside the category's rules is dropped.
 * The result never contains a price: costs are worked out by the server.
 */
export function resolveAdvice(advice) {
  const category = getCategory(advice.category);
  if (!category) return null;
  const style =
    ART_STYLES.find(
      (s) => s.key === (advice.artStyle ?? category.defaults.style),
    ) ?? ART_STYLES.find((s) => s.key === category.defaults.style);
  const ageMin = Math.min(advice.ageMin, advice.ageMax);
  const ageMax = Math.max(advice.ageMin, advice.ageMax);
  return {
    category: category.key,
    subcategory: category.subcategories.includes(advice.subcategory)
      ? advice.subcategory
      : undefined,
    title: advice.title,
    subtitle: advice.subtitle,
    ageMin,
    ageMax,
    language: advice.language ?? "en",
    pageCount: Math.min(
      300,
      Math.max(2, advice.pageCount ?? category.defaults.pageCount),
    ),
    size: advice.size ?? category.defaults.size,
    orientation: advice.orientation ?? "portrait",
    artStyle: style.key,
    artStyleLabel: style.label,
    artStylePrompt: style.prompt,
    palette: advice.palette?.length
      ? advice.palette
      : style.palette
        ? [style.palette]
        : [],
    difficulty: advice.difficulty,
    learningObjectives: advice.learningObjectives ?? [],
    coverStyle: advice.coverStyle,
    layoutStyle: advice.layoutStyle,
    additionalPages: [
      ...new Set(
        (advice.additionalPages ?? []).filter((t) =>
          category.pageTypes.includes(t),
        ),
      ),
    ],
    rationale: advice.rationale,
  };
}

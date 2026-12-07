// Shared enums. Single source of truth for API, worker and (later) the Studio.

export const BOOK_STATUS = [
  "DRAFT",
  "GENERATING",
  "EDITING",
  "UNDER_REVIEW",
  "APPROVED",
  "PUBLISHED", // explicit action only, never set by the pipeline
];

export const JOB_STATE = [
  "QUEUED",
  "RUNNING",
  "RETRY_WAIT",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "STALE",
];

export const PIPELINE_STAGES = [
  "INTERPRET",
  "BLUEPRINT",
  "MANUSCRIPT",
  "ART_BIBLE",
  "ASSETS",
  "COMPOSE",
  "PREFLIGHT",
  "DRAFT_PDF",
  "PRINT_PDF", // only run by an explicit print export, never by a normal run
  "REVIEW",
];

/** Stages the machine runs by itself. REVIEW is a human step, so automatic runs stop before it. */
export const AUTO_STAGES = PIPELINE_STAGES.filter(
  (s) => s !== "REVIEW" && s !== "PRINT_PDF",
);

export const PAGE_TYPES = [
  "FRONT_COVER",
  "BACK_COVER",
  "TITLE",
  "COPYRIGHT",
  "STORY",
  "ACTIVITY",
  "TRACING",
  "COUNTING",
  "MATCHING",
  "COLORING",
  "PUZZLE",
  "PARENT_GUIDE",
  "ANSWER_KEY",
  "CERTIFICATE",
  "ABOUT_AUTHOR",
  "BLANK",
];

export const ROLES = ["OWNER", "EDITOR", "VIEWER"];

export const AI_MODES = ["demo", "live"];

export const PAGE_SIZES = [
  "A4",
  "A5",
  "LETTER",
  "HALF_LETTER",
  "KDP_8X10",
  "SQUARE_8",
  "SQUARE_85",
  "POCKET_6X9",
  "PORTRAIT_9X12",
  "LANDSCAPE_LETTER",
  "SQUARE",
  "LANDSCAPE",
  "CUSTOM",
];

/** Names the founder sees. KDP_8X10 and POCKET_6X9 are Amazon KDP paperback trim sizes. */
export const PAGE_SIZE_LABEL = {
  A4: "A4 (210 x 297 mm)",
  A5: "A5 (148 x 210 mm)",
  HALF_LETTER: "US Half Letter (5.5 x 8.5 in)",
  SQUARE_8: "Square (8 x 8 in)",
  PORTRAIT_9X12: "Large portrait (9 x 12 in)",
  LANDSCAPE_LETTER: "Landscape Letter (11 x 8.5 in)",
  CUSTOM: "Custom size",
  LETTER: "US Letter (8.5 x 11 in)",
  KDP_8X10: "8 x 10 in (KDP)",
  SQUARE_85: "Square (8.5 x 8.5 in)",
  POCKET_6X9: "Pocket (6 x 9 in)",
  SQUARE: "Square (210 x 210 mm)",
  LANDSCAPE: "Landscape (297 x 210 mm)",
};

// Physical sizes in millimetres. Geometry everywhere is millimetres.
export const PAGE_SIZE_MM = {
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
  HALF_LETTER: { widthMm: 139.7, heightMm: 215.9 },
  SQUARE_8: { widthMm: 203.2, heightMm: 203.2 },
  PORTRAIT_9X12: { widthMm: 228.6, heightMm: 304.8 },
  LANDSCAPE_LETTER: { widthMm: 279.4, heightMm: 215.9 },
  LETTER: { widthMm: 215.9, heightMm: 279.4 },
  KDP_8X10: { widthMm: 203.2, heightMm: 254 },
  SQUARE_85: { widthMm: 215.9, heightMm: 215.9 },
  POCKET_6X9: { widthMm: 152.4, heightMm: 228.6 },
  SQUARE: { widthMm: 210, heightMm: 210 },
  LANDSCAPE: { widthMm: 297, heightMm: 210 },
};

export const GENERATION_MODES = ["automatic", "guided"];

export const COLOR_MODES = ["full", "ink_saving", "line_art"];

export const CUSTOM_SIZE_LIMITS_MM = { min: 76, max: 610 }; // 3 to 24 inches

/** Physical page size in millimetres for a brief. A custom size carries its own width and height. */
export function pageDimensionsMm(pageSize, customSize) {
  if (pageSize === "CUSTOM") {
    const w = customSize?.widthMm;
    const h = customSize?.heightMm;
    if (Number.isFinite(w) && Number.isFinite(h))
      return { widthMm: w, heightMm: h };
    return { ...PAGE_SIZE_MM.A4 };
  }
  return { ...(PAGE_SIZE_MM[pageSize] ?? PAGE_SIZE_MM.A4) };
}

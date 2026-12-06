// Shared enums. Single source of truth for API, worker and (later) the Studio.

export const CATEGORY_KEYS = [
  "PRESCHOOL_WORKBOOK",
  "BUSY_BOOK",
  "ACTIVITY_BOOK",
  "STORYBOOK",
  "EMOTIONAL_LEARNING",
  "COLORING_CHILD",
  "COLORING_ADULT",
  "CURRICULUM_BUNDLE",
  "PERSONALIZED_BOOK",
  "WORD_PUZZLE",
  "GENERAL_BOOK",
];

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
  "REVIEW",
];

/** Stages the machine runs by itself. REVIEW is a human step, so automatic runs stop before it. */
export const AUTO_STAGES = PIPELINE_STAGES.filter((s) => s !== "REVIEW");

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
];

export const ROLES = ["OWNER", "EDITOR", "VIEWER"];

export const AI_MODES = ["demo", "live"];

export const PAGE_SIZES = ["A4", "LETTER", "SQUARE", "LANDSCAPE"];

// Physical sizes in millimetres. Geometry everywhere is millimetres.
export const PAGE_SIZE_MM = {
  A4: { widthMm: 210, heightMm: 297 },
  LETTER: { widthMm: 215.9, heightMm: 279.4 },
  SQUARE: { widthMm: 210, heightMm: 210 },
  LANDSCAPE: { widthMm: 297, heightMm: 210 },
};

export const GENERATION_MODES = ["automatic", "guided"];

export const COLOR_MODES = ["full", "ink_saving", "line_art"];

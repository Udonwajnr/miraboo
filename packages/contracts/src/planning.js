import { z } from "zod";
import { PAGE_TYPES, PAGE_SIZES } from "./enums.js";
import { CATEGORY_KEYS, ART_STYLE_KEYS } from "./categories.js";

/**
 * Shapes Gemini must return for the planning stages. They are sent to the model as a JSON
 * schema AND checked again here with Zod, because the provider is never trusted.
 * Keep them plain (no defaults, unions or records) so every model accepts the schema.
 */

export const recommendationSchema = z.object({
  title: z.string().min(1).max(160),
  category: z.enum(CATEGORY_KEYS),
  ageMin: z.number().int().min(0).max(99),
  ageMax: z.number().int().min(0).max(99),
  artDirection: z.object({
    style: z.string().min(1).max(200),
    palette: z.string().max(200),
  }),
  structureNote: z.string().max(600),
  assumptions: z.array(z.string().max(300)).max(10),
});

/**
 * What the configuration advisor returns before a book exists. It carries creative settings only.
 * The price is never in here: the server works it out from its own rates.
 */
export const advisorSchema = z.object({
  category: z.enum(CATEGORY_KEYS),
  subcategory: z.string().max(60).optional(),
  title: z.string().min(1).max(160),
  subtitle: z.string().max(200).optional(),
  ageMin: z.number().int().min(0).max(99),
  ageMax: z.number().int().min(0).max(99),
  language: z.string().min(2).max(8).default("en"),
  pageCount: z.number().int().min(2).max(300).optional(),
  size: z.enum(PAGE_SIZES.filter((s) => s !== "CUSTOM")).optional(),
  orientation: z.enum(["portrait", "landscape", "square"]).optional(),
  artStyle: z.enum(ART_STYLE_KEYS).optional(),
  palette: z.array(z.string().max(40)).max(6).default([]),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  learningObjectives: z.array(z.string().max(160)).max(8).default([]),
  coverStyle: z.string().max(80).optional(),
  layoutStyle: z.string().max(80).optional(),
  additionalPages: z.array(z.enum(PAGE_TYPES)).max(8).default([]),
  rationale: z.string().max(600),
});

export const blueprintPageSchema = z.object({
  id: z.string().regex(/^p\d{2,3}$/, "page ids look like p01, p02, ..."),
  order: z.number().int().min(1).max(300),
  type: z.enum(PAGE_TYPES),
  intent: z.string().min(1).max(400),
  objective: z.string().max(300),
  artBrief: z.string().max(600),
});

export const characterSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(600),
});

export const blueprintSchema = z.object({
  title: z.string().min(1).max(160),
  summary: z.string().min(1).max(1000),
  narrativeArc: z.string().max(1000),
  visualStyle: z.string().min(1).max(400),
  characters: z.array(characterSchema).max(12),
  pages: z.array(blueprintPageSchema).min(2).max(300),
  assumptions: z.array(z.string().max(300)).max(10),
});

/** Rules a schema cannot express. Returns a list of plain-language problems (empty means fine). */
export function checkBlueprint(
  blueprint,
  { totalPages, requiredTypes = null },
) {
  const issues = [];
  const pages = blueprint.pages;
  if (pages.length !== totalPages)
    issues.push(
      `The plan has ${pages.length} pages but exactly ${totalPages} are required, covers included.`,
    );
  const ids = new Set();
  pages.forEach((p, i) => {
    if (ids.has(p.id)) issues.push(`Page id ${p.id} is used twice.`);
    ids.add(p.id);
    if (p.order !== i + 1)
      issues.push(
        `Page ${p.id} has order ${p.order} but is in position ${i + 1}.`,
      );
  });
  if (pages[0]?.type !== "FRONT_COVER")
    issues.push("The first page must be a FRONT_COVER.");
  if (pages.at(-1)?.type !== "BACK_COVER")
    issues.push("The last page must be a BACK_COVER.");
  if (
    pages
      .slice(1, -1)
      .some((p) => p.type === "FRONT_COVER" || p.type === "BACK_COVER")
  )
    issues.push("Covers may only be the first and last page.");
  if (requiredTypes) {
    const wrong = pages
      .map((p, i) =>
        requiredTypes[i] && p.type !== requiredTypes[i]
          ? `${p.id} must be ${requiredTypes[i]} but is ${p.type}`
          : null,
      )
      .filter(Boolean);
    if (wrong.length)
      issues.push(
        `The page types must follow the required list exactly: ${wrong.slice(0, 6).join("; ")}.`,
      );
  }
  if (pages.some((p) => p.type === "COLORING")) {
    const briefs = pages
      .filter((p) => p.type === "COLORING")
      .map((p) => p.artBrief.trim().toLowerCase());
    if (new Set(briefs).size !== briefs.length)
      issues.push(
        "Two coloring pages have the same art brief. Every picture must show a different subject.",
      );
  }
  return issues;
}

export const manuscriptPageSchema = z.object({
  id: z.string().min(1).max(20),
  title: z.string().max(200),
  text: z.string().max(3000),
  instructions: z.string().max(800),
  items: z.array(z.string().max(200)).max(30),
});

/** Three different ways to say the same page. */
export const rewriteSchema = z.object({
  options: z
    .array(z.object({ text: z.string().trim().min(1).max(2000) }))
    .length(3),
});

export const manuscriptBatchSchema = z.object({
  pages: z.array(manuscriptPageSchema).min(1).max(40),
});

/** The returned pages must be exactly the requested ones, and each must carry real content. */
export function checkManuscript(batch, expectedIds) {
  const issues = [];
  const got = batch.pages.map((p) => p.id);
  const missing = expectedIds.filter((id) => !got.includes(id));
  const extra = got.filter((id) => !expectedIds.includes(id));
  if (missing.length) issues.push(`Missing pages: ${missing.join(", ")}.`);
  if (extra.length) issues.push(`Unrequested pages: ${extra.join(", ")}.`);
  if (new Set(got).size !== got.length)
    issues.push("A page id appears more than once.");
  for (const p of batch.pages) {
    if (
      !p.title.trim() &&
      !p.text.trim() &&
      !p.instructions.trim() &&
      p.items.length === 0
    )
      issues.push(`Page ${p.id} has no content.`);
  }
  return issues;
}

// ---- Art bible (Phase B2) ----------------------------------------------------------------

/** Page types that get a generated illustration. Exercise pages are drawn by the layout engine later. */
export const ART_PAGE_TYPES = [
  "FRONT_COVER",
  "BACK_COVER",
  "STORY",
  "COLORING",
];
export const pageNeedsArt = (type) => ART_PAGE_TYPES.includes(type);

/** Pages whose content is drawn by code (letters, numbers, mazes, answers), so no AI text is written for them. */
export const CODE_DRAWN_PAGE_TYPES = [
  "TRACING",
  "COUNTING",
  "MATCHING",
  "ACTIVITY",
  "PUZZLE",
  "ANSWER_KEY",
];
export const isCodeDrawn = (type) => CODE_DRAWN_PAGE_TYPES.includes(type);

/** Pages that carry no words at all: a picture to colour, or a blank page. */
export const TEXTLESS_PAGE_TYPES = ["COLORING", "BLANK"];
export const isTextless = (type) => TEXTLESS_PAGE_TYPES.includes(type);

export const IMAGE_ASPECTS = [
  "1:1",
  "3:4",
  "4:3",
  "2:3",
  "3:2",
  "9:16",
  "16:9",
];
/** The supported picture shape closest to a page, so a picture fills the page it is made for. */
export function nearestAspect(widthMm, heightMm) {
  const want = widthMm / heightMm;
  return IMAGE_ASPECTS.reduce(
    (best, a) => {
      const [w, h] = a.split(":").map(Number);
      return Math.abs(w / h - want) < Math.abs(best[0] - want)
        ? [w / h, a]
        : best;
    },
    [Infinity, "3:4"],
  )[1];
}

export const SAFE_TEXT_AREAS = ["top", "bottom", "left", "right", "none"];

export const artBibleSchema = z.object({
  style: z.string().min(1).max(400),
  palette: z
    .array(
      z.object({
        name: z.string().min(1).max(40),
        hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "use #RRGGBB"),
      }),
    )
    .min(3)
    .max(8),
  rules: z.array(z.string().max(200)).max(8),
  environments: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: z.string().min(1).max(80),
        description: z.string().min(1).max(500),
      }),
    )
    .max(10),
  characters: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: z.string().min(1).max(80),
        physicalTraits: z.string().min(1).max(500),
        clothing: z.string().max(300),
        colors: z.array(z.string().max(40)).max(8),
        poses: z.array(z.string().max(120)).max(6),
        sheetPrompt: z.string().min(1).max(800),
      }),
    )
    .max(6),
  scenes: z
    .array(
      z.object({
        pageId: z.string().regex(/^p\d{2,3}$/),
        prompt: z.string().min(1).max(900),
        aspectRatio: z.enum(IMAGE_ASPECTS),
        safeTextArea: z.enum(SAFE_TEXT_AREAS),
        characterIds: z.array(z.string().max(40)).max(3),
        environmentId: z.string().max(40),
      }),
    )
    .max(300),
});

/** Every page that needs art has exactly one scene, and every reference points at something real. */
export function checkArtBible(bible, blueprint) {
  const issues = [];
  const needs = blueprint.pages
    .filter((p) => pageNeedsArt(p.type))
    .map((p) => p.id);
  const have = bible.scenes.map((s) => s.pageId);
  const missing = needs.filter((id) => !have.includes(id));
  const extra = have.filter((id) => !needs.includes(id));
  if (missing.length)
    issues.push(`Missing scenes for pages: ${missing.join(", ")}.`);
  if (extra.length)
    issues.push(`Scenes for pages that do not need art: ${extra.join(", ")}.`);
  if (new Set(have).size !== have.length)
    issues.push("A page has more than one scene.");
  const charIds = new Set(bible.characters.map((c) => c.id));
  const envIds = new Set(bible.environments.map((e) => e.id));
  for (const c of blueprint.characters)
    if (!charIds.has(c.id))
      issues.push(
        `Character ${c.id} from the plan has no entry in the art bible.`,
      );
  for (const s of bible.scenes) {
    for (const id of s.characterIds)
      if (!charIds.has(id))
        issues.push(`Scene ${s.pageId} uses unknown character ${id}.`);
    if (s.environmentId && !envIds.has(s.environmentId))
      issues.push(
        `Scene ${s.pageId} uses unknown environment ${s.environmentId}.`,
      );
  }
  return issues;
}

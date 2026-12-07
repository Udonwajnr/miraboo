import { PAGE_SIZE_MM, PAGE_SIZE_LABEL, sceneSchema } from "@mirabo/contracts";
import { fitText } from "./fit.js";

const A4 = PAGE_SIZE_MM.A4;
const MIN_PT = 9;

const ROLE_STYLE = {
  title: { font: "childHeading", pt: 34, align: "center", color: "#1E2B26" },
  subtitle: { font: "instructions", pt: 16, align: "center", color: "#1E2B26" },
  age: { font: "instructions", pt: 12, align: "center", color: "#1E2B26" },
  body: { font: "story", pt: 17, align: "left", color: "#1E2B26" },
  instruction: {
    font: "instructions",
    pt: 16,
    align: "left",
    color: "#1E2B26",
  },
  heading: { font: "childHeading", pt: 22, align: "left", color: "#1E2B26" },
  summary: { font: "instructions", pt: 14, align: "center", color: "#1E2B26" },
  license: { font: "instructions", pt: 9, align: "center", color: "#4A5A53" },
  copyright: { font: "instructions", pt: 10, align: "left", color: "#4A5A53" },
  name: { font: "childHeading", pt: 24, align: "center", color: "#1E2B26" },
  note: { font: "instructions", pt: 10, align: "center", color: "#8A948F" },
};

const round = (n) => Math.round(n * 100) / 100;

/** Pick the template for a page. Story pages follow where the art director kept space for text. */
export function chooseTemplate({ page, art, category, pageSize, templates }) {
  const byKey = (key) => templates.find((t) => t.key === key);
  if (page.type === "STORY") {
    if (!art) return byKey("story_text_only");
    return art.metadata?.safeTextArea === "bottom"
      ? byKey("story_full_page")
      : byKey("story_image_top");
  }
  const fits = templates.filter((t) => t.pageTypes.includes(page.type));
  return (
    fits.find(
      (t) => t.categories.includes(category) && t.sizes.includes(pageSize),
    ) ??
    fits.find((t) => t.categories.includes(category)) ??
    fits[0] ??
    null
  );
}

/** What text goes in a slot, taken from the page's content, never invented. */
function slotText({ role, page, book, brief, exercise }) {
  const c = page.content ?? {};
  const title = c.title || book.title;
  switch (role) {
    case "title":
      return title;
    case "subtitle":
      return page.type === "FRONT_COVER" ? c.text || "" : "";
    case "age":
      return brief.ageMin != null
        ? `Ages ${brief.ageMin} to ${brief.ageMax}`
        : "";
    case "body":
      return (
        c.text ||
        [c.instructions, ...(c.items ?? [])].filter(Boolean).join("\n")
      );
    case "instruction":
      return exercise?.instruction || c.instructions || c.text || "";
    case "heading":
      return c.title || (page.type === "ANSWER_KEY" ? "Answer key" : "");
    case "summary":
      return c.text || "";
    case "license":
      return "Created with Mirabo. Create and Dream.";
    case "copyright":
      return `${title}\nAll rights reserved. Review this page before publishing.`;
    case "name":
      return c.text || "";
    case "note":
      return (
        c.text ||
        "This page is left blank on purpose, so markers cannot soak through to the picture on the other side."
      );
    default:
      return c.text || "";
  }
}

/**
 * Turn a page's content and artwork into a positioned, editable scene using a registry template.
 * Pure function: same input, same scene. Returns the scene plus any problems it noticed.
 */
export function composePage({
  page,
  book,
  brief,
  templates,
  theme,
  assetsById,
  exercises = new Map(),
  pageSize = "A4",
  sizeMm = null,
}) {
  const warnings = [];
  const size = sizeMm ?? PAGE_SIZE_MM[pageSize] ?? A4;
  const sx = size.widthMm / A4.widthMm;
  const sy = size.heightMm / A4.heightMm;
  if (!["A4", "LETTER"].includes(pageSize))
    warnings.push({
      code: "TEMPLATE_SCALED",
      message: `Templates are drawn for A4 and were stretched to ${PAGE_SIZE_LABEL[pageSize] ?? pageSize}.`,
    });

  const exercise = exercises.get(page.pageId);
  const art = page.assetIds?.length ? assetsById.get(page.assetIds[0]) : null;
  const category = book.categoryKey ?? brief.category;
  const template = chooseTemplate({ page, art, category, pageSize, templates });
  const fonts = theme?.tokens?.fonts ?? {};
  // Pages meant to be coloured or left blank are plain white: a tinted page wastes ink and spoils the colours.
  const plain = page.type === "COLORING" || page.type === "BLANK";
  const background = plain
    ? "#FFFFFF"
    : (theme?.tokens?.colors?.pageBackground ?? "#FFF9E8");
  const elements = [];
  const geom = (s) => ({
    x: round(s.x * sx),
    y: round(s.y * sy),
    w: round(s.w * sx),
    h: round(s.h * sy),
  });

  if (!template) {
    warnings.push({
      code: "NO_TEMPLATE",
      message: `No template for page type ${page.type}.`,
    });
    return {
      scene: sceneSchema.parse({
        widthMm: size.widthMm,
        heightMm: size.heightMm,
        background,
        elements,
      }),
      templateKey: null,
      warnings,
    };
  }

  const overlay =
    Boolean(art) &&
    template.slots.some(
      (s) => s.kind === "image" && s.w >= A4.widthMm && s.h >= A4.heightMm,
    );
  for (const slot of template.slots) {
    const g = geom(slot);
    if (slot.kind === "image") {
      if (!art) {
        warnings.push({
          code: "MISSING_ART",
          message: `Page ${page.pageId} has no picture yet.`,
        });
        continue;
      }
      elements.push({
        id: `${page.pageId}-${slot.id}`,
        type: "image",
        assetId: art.id,
        fit: page.type === "COLORING" ? "contain" : "cover",
        zIndex: 0,
        ...g,
      }); // line art is never cropped
    } else if (slot.kind === "text") {
      const role = slot.role ?? "body";
      const value = slotText({ role, page, book, brief, exercise });
      if (!value.trim()) continue;
      const style = ROLE_STYLE[role] ?? ROLE_STYLE.body;
      const wanted =
        role === "body" && brief.ageMax <= 7
          ? Math.max(style.pt, 18)
          : style.pt;
      const fit = fitText({
        text: value,
        widthMm: g.w,
        heightMm: g.h,
        startPt: wanted,
        minPt: MIN_PT,
        lineHeight: 1.3,
      });
      if (!fit.fits)
        warnings.push({
          code: "TEXT_OVERFLOW",
          message: `Text in ${slot.id} on ${page.pageId} does not fit even at ${MIN_PT} pt.`,
        });
      // Text laid over a full-page picture gets a soft panel behind it so it stays readable.
      if (
        overlay &&
        ["title", "body", "summary", "subtitle", "age"].includes(role)
      ) {
        elements.push({
          id: `${page.pageId}-${slot.id}-panel`,
          type: "shape",
          shape: "rect",
          fill: "#FFF9E8",
          opacity: 0.82,
          zIndex: 1,
          locked: true,
          ...geom({
            x: slot.x - 4,
            y: slot.y - 3,
            w: slot.w + 8,
            h: slot.h + 6,
          }),
        });
      }
      elements.push({
        id: `${page.pageId}-${slot.id}`,
        type: "text",
        text: value,
        contentKey: `content.${slot.id === "title" ? "title" : "text"}`,
        fontFamily: fonts[style.font] ?? "sans-serif",
        fontSizePt: fit.fontSizePt,
        align: style.align,
        lineHeight: 1.3,
        color: style.color,
        zIndex: 2,
        ...g,
      });
    } else if (slot.kind === "vectorExercise") {
      const base = {
        id: `${page.pageId}-${slot.id}`,
        type: "vectorExercise",
        zIndex: 1,
        ...g,
      };
      if (exercise)
        elements.push({
          ...base,
          exerciseKind: exercise.exerciseKind,
          seed: exercise.seed,
          payload: exercise.payload,
        });
      else {
        warnings.push({
          code: "EXERCISE_PLACEHOLDER",
          message: `Page ${page.pageId} has an exercise slot but no exercise was planned for it.`,
        });
        elements.push({
          ...base,
          exerciseKind: "tracing",
          seed: `${book.id}:${page.pageId}`,
          payload: { placeholder: true, slot: slot.id },
        });
      }
    }
  }
  const scene = sceneSchema.parse({
    widthMm: size.widthMm,
    heightMm: size.heightMm,
    background,
    elements,
  });
  return { scene, templateKey: template.key, warnings };
}

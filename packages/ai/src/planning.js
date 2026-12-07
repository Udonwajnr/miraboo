import {
  ART_STYLE_KEYS,
  strategyOf,
  coloringPlan,
  coloringRules,
  rewriteSchema,
  advisorSchema,
  resolveAdvice,
  recommendationSchema,
  blueprintSchema,
  checkBlueprint,
  manuscriptBatchSchema,
  checkManuscript,
  artBibleSchema,
  checkArtBible,
  pageNeedsArt,
} from "@mirabo/contracts";
import { AdapterError } from "./contract.js";

/**
 * The three planning calls. Each takes an optional `onUsage({ args, result | error })`
 * hook that is awaited after EVERY provider call, so spending is recorded even when a
 * call fails or has to be repaired.
 */
function caller(adapter, onUsage) {
  return async (args) => {
    try {
      const result = await adapter.generateStructured(args);
      await onUsage?.({ args, result });
      return result;
    } catch (error) {
      await onUsage?.({ args, error });
      throw error;
    }
  };
}

/**
 * The configuration advisor. It runs before a book exists, so there is no book budget to charge:
 * the caller records the cost against the workspace. Only enabled categories can come back.
 */
export async function adviseBook({
  adapter,
  idea,
  hints = {},
  categories,
  onUsage,
}) {
  const call = caller(adapter, onUsage);
  const listed = categories.map((c) => ({
    key: c.key,
    label: c.label ?? c.name,
    subcategories: c.subcategories ?? [],
    ageMin: c.ageMin,
    ageMax: c.ageMax,
    pageTypes: c.pageTypes,
    defaults: c.defaults,
  }));
  const { data } = await call({
    task: "advise",
    schema: advisorSchema,
    input: { idea, hints, categories: listed, artStyles: ART_STYLE_KEYS },
  });
  if (!categories.some((c) => c.key === data.category)) {
    throw new AdapterError(
      "INVALID_JSON",
      `Recommended category ${data.category} is not available.`,
      { retryable: false },
    );
  }
  return resolveAdvice(data);
}

export async function recommendBrief({ adapter, brief, categories, onUsage }) {
  const call = caller(adapter, onUsage);
  const { data } = await call({
    task: "recommend",
    schema: recommendationSchema,
    input: {
      brief,
      categories: categories.map((c) => ({
        key: c.key,
        name: c.name,
        ageMin: c.ageMin,
        ageMax: c.ageMax,
      })),
    },
  });
  // Only suggest categories that are actually enabled.
  const allowed = new Set(categories.map((c) => c.key));
  if (!allowed.has(data.category)) {
    throw new AdapterError(
      "INVALID_JSON",
      `Recommended category ${data.category} is not enabled.`,
      { retryable: false },
    );
  }
  return data;
}

/** Plan the pages. If the plan breaks a rule (like the page count), ask once for a fix. */
export async function planBlueprint({
  adapter,
  brief,
  recommendation = null,
  onUsage,
}) {
  const call = caller(adapter, onUsage);
  // A coloring book's page types are fixed by code, so the page count and the blank pages are always right.
  const requiredTypes =
    strategyOf(brief.category) === "coloring" ? coloringPlan(brief) : null;
  const base = {
    brief,
    recommendation,
    ...(requiredTypes ? { requiredTypes } : {}),
  };
  let fix = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await call({
      task: "blueprint",
      schema: blueprintSchema,
      input: fix ? { ...base, fix } : base,
    });
    const issues = checkBlueprint(data, {
      totalPages: brief.totalPages,
      requiredTypes,
    });
    if (issues.length === 0) return data;
    fix = issues;
  }
  throw new AdapterError(
    "INVALID_JSON",
    `The plan still broke the rules after one correction: ${fix.join(" ")}`,
    { retryable: false },
  );
}

/** Write the text for the given page ids only. */
export async function writeManuscript({
  adapter,
  brief,
  blueprint,
  pageIds,
  storySoFar = [],
  onUsage,
}) {
  const call = caller(adapter, onUsage);
  const wanted = new Set(pageIds);
  const base = {
    brief: {
      title: blueprint.title,
      ageMin: brief.ageMin,
      ageMax: brief.ageMax,
      language: brief.language,
      locale: brief.locale,
      category: brief.category,
    },
    blueprint: {
      summary: blueprint.summary,
      narrativeArc: blueprint.narrativeArc,
      characters: blueprint.characters,
      pages: blueprint.pages.map((p) => ({
        id: p.id,
        type: p.type,
        intent: p.intent,
        objective: p.objective,
        write: wanted.has(p.id),
      })),
    },
    pageIds,
    storySoFar,
  };
  let fix = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await call({
      task: "manuscript",
      schema: manuscriptBatchSchema,
      input: fix ? { ...base, fix } : base,
    });
    const issues = checkManuscript(data, pageIds);
    if (issues.length === 0) return data.pages;
    fix = issues;
  }
  throw new AdapterError(
    "INVALID_JSON",
    `The manuscript still had problems after one correction: ${fix.join(" ")}`,
    { retryable: false },
  );
}

/** Three new versions of one page's words. The caller picks one, so nothing is saved here. */
export async function rewritePageText({
  adapter,
  book,
  brief,
  page,
  before = "",
  after = "",
  instruction = "",
  onUsage,
}) {
  const call = caller(adapter, onUsage);
  const blueprint = book.outline?.blueprint ?? {};
  const input = {
    brief: {
      title: blueprint.title ?? book.title,
      ageMin: brief.ageMin,
      ageMax: brief.ageMax,
      language: brief.language,
      locale: brief.locale,
      category: brief.category,
    },
    summary: blueprint.summary,
    characters: blueprint.characters,
    page: { type: page.type, intent: page.content?.intent },
    before,
    after,
    current: page.content?.text ?? "",
    instruction,
  };
  const { data } = await call({
    task: "rewrite",
    schema: rewriteSchema,
    input,
  });
  return data.options.map((o) => o.text);
}

/** The visual director: style, palette, characters and one scene prompt per illustrated page. */
export async function planArtBible({ adapter, brief, blueprint, onUsage }) {
  const call = caller(adapter, onUsage);
  const base = {
    brief: {
      ageMin: brief.ageMin,
      ageMax: brief.ageMax,
      category: brief.category,
      artDirection: brief.artDirection,
      colorMode: brief.colorMode,
    },
    blueprint: {
      title: blueprint.title,
      visualStyle: blueprint.visualStyle,
      characters: blueprint.characters,
      pages: blueprint.pages.map((p) => ({
        id: p.id,
        type: p.type,
        intent: p.intent,
        artBrief: p.artBrief,
      })),
    },
    pagesNeedingArt: blueprint.pages
      .filter((p) => pageNeedsArt(p.type))
      .map((p) => p.id),
  };
  let fix = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await call({
      task: "artbible",
      schema: artBibleSchema,
      input: fix ? { ...base, fix } : base,
    });
    const issues = checkArtBible(data, blueprint);
    if (issues.length === 0) return data;
    fix = issues;
  }
  throw new AdapterError(
    "INVALID_JSON",
    `The art bible still had problems after one correction: ${fix.join(" ")}`,
    { retryable: false },
  );
}

/**
 * One paid image call, reported to the ledger whether it works or not.
 * `args` is what gets hashed and logged; reference bytes are replaced by their hashes.
 */
export async function makeImage({
  adapter,
  prompt,
  references = [],
  aspectRatio,
  resolution,
  onUsage,
}) {
  const args = {
    task: "image",
    input: {
      prompt,
      aspectRatio,
      resolution,
      references: references.map((r) => r.hash ?? "ref"),
    },
  };
  try {
    const result = await adapter.generateImage({
      prompt,
      references,
      aspectRatio,
      resolution,
    });
    await onUsage?.({ args, result });
    return result;
  } catch (error) {
    await onUsage?.({ args, error });
    throw error;
  }
}

/**
 * The text for one coloring page. The founder's options (line thickness, detail, background) decide
 * the drawing rules; the model's scene only supplies the subject, so a stray "watercolour" in a
 * scene can never turn a coloring page into a painting.
 */
export function composeColoringPrompt({
  scene,
  settings = {},
  ageMin,
  ageMax,
}) {
  const young = typeof ageMax === "number" && ageMax <= 7;
  return [
    coloringRules(settings),
    `Subject: ${scene.prompt}`,
    young
      ? `For children aged ${ageMin ?? 3} to ${ageMax}: friendly and not scary.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** One paid picture change, reported to the ledger whether it works or not. The source picture is changed, not redrawn. */
export async function makeEdit({ adapter, sourceAsset, prompt, onUsage }) {
  const args = {
    task: "image-edit",
    input: { prompt, source: sourceAsset.hash ?? "source" },
  };
  try {
    const result = await adapter.editImage({ sourceAsset, prompt });
    await onUsage?.({ args, result });
    return result;
  } catch (error) {
    await onUsage?.({ args, error });
    throw error;
  }
}

/** Build the text sent with an image: style, palette, rules, the scene and the space kept for text. */
export function composeImagePrompt({ artBible, scene, characters = [] }) {
  const palette = artBible.palette.map((c) => `${c.name} ${c.hex}`).join(", ");
  const who = characters
    .map(
      (c) =>
        `${c.name}: ${c.physicalTraits}${c.clothing ? `; wearing ${c.clothing}` : ""}`,
    )
    .join(" | ");
  const space =
    scene.safeTextArea === "none"
      ? ""
      : ` Keep the ${scene.safeTextArea} area calm and uncluttered so text can be placed there.`;
  return [
    `Style: ${artBible.style}. Palette: ${palette}.`,
    scene.prompt,
    who && `Characters (match the attached reference sheets exactly): ${who}.`,
    space.trim(),
    "Original artwork. No text, no lettering, no numbers, no watermarks, no logos, no signatures.",
    ...artBible.rules,
  ]
    .filter(Boolean)
    .join(" ");
}

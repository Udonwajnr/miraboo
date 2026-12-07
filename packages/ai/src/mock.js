import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { AdapterError, ASPECT_RATIOS } from "./contract.js";

const PROVIDER = "mock";
const MODEL = "mock-v1";

const hashOf = (value) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest();

function parseAspect(aspectRatio) {
  if (!ASPECT_RATIOS.includes(aspectRatio)) {
    throw new AdapterError(
      "UNSUPPORTED_INPUT",
      `Unsupported aspect ratio "${aspectRatio}"`,
    );
  }
  const [w, h] = aspectRatio.split(":").map(Number);
  return { w, h };
}

/** Deterministic colour pair from a prompt, so the same prompt always gives the same picture. */
function paletteFor(prompt) {
  const d = hashOf(prompt);
  const hue = (d[0] / 255) * 360;
  const hsl = (h, s, l) => {
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return Math.round(
        255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
      );
    };
    return `rgb(${f(0)},${f(8)},${f(4)})`;
  };
  return {
    bg: hsl(hue, 0.45, 0.82),
    fg: hsl((hue + 40) % 360, 0.5, 0.45),
    accent: hsl((hue + 180) % 360, 0.6, 0.6),
  };
}

async function drawPlaceholder(
  prompt,
  { aspectRatio = "1:1", resolution = 512 },
) {
  const { w, h } = parseAspect(aspectRatio);
  const longSide = Math.min(2048, Math.max(64, Number(resolution) || 512));
  const width = w >= h ? longSide : Math.round((longSide * w) / h);
  const height = h >= w ? longSide : Math.round((longSide * h) / w);
  const { bg, fg, accent } = paletteFor(prompt);
  if (/coloring book page/i.test(prompt)) {
    // A plain outline drawing, like the real thing should give: black lines, white paper, closed shapes.
    const d = hashOf(prompt);
    const r = Math.min(width, height) * (0.22 + (d[1] / 255) * 0.1);
    const line = Math.max(4, Math.round(Math.min(width, height) / 90));
    const outline = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect width="100%" height="100%" fill="#fff"/>
      <g fill="none" stroke="#000" stroke-width="${line}" stroke-linejoin="round">
        <circle cx="${width / 2}" cy="${height * 0.45}" r="${r}"/>
        <ellipse cx="${width / 2}" cy="${height * 0.78}" rx="${r * 0.9}" ry="${r * 0.4}"/>
        <circle cx="${width / 2 - r * 0.35}" cy="${height * 0.4}" r="${r * 0.12}"/>
        <circle cx="${width / 2 + r * 0.35}" cy="${height * 0.4}" r="${r * 0.12}"/>
        <path d="M ${width / 2 - r * 0.4} ${height * 0.52} Q ${width / 2} ${height * 0.6} ${width / 2 + r * 0.4} ${height * 0.52}"/>
      </g></svg>`;
    return {
      bytes: await sharp(Buffer.from(outline)).png().toBuffer(),
      width,
      height,
    };
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="${bg}"/>
    <circle cx="${width * 0.72}" cy="${height * 0.28}" r="${Math.min(width, height) * 0.12}" fill="${accent}"/>
    <ellipse cx="${width * 0.3}" cy="${height * 1.02}" rx="${width * 0.55}" ry="${height * 0.3}" fill="${fg}"/>
    <ellipse cx="${width * 0.85}" cy="${height * 1.05}" rx="${width * 0.5}" ry="${height * 0.26}" fill="${fg}" opacity="0.7"/>
  </svg>`;
  const bytes = await sharp(Buffer.from(svg)).png().toBuffer();
  return { bytes, width, height };
}

// Canned structured outputs for demo mode. Real planning arrives with the live adapter.
const FIXTURES = {
  outline: ({ totalPages = 4, title = "Untitled" }) => ({
    title,
    pages: Array.from({ length: totalPages }, (_, i) => ({
      id: `p${String(i + 1).padStart(2, "0")}`,
      order: i + 1,
      type:
        i === 0 ? "FRONT_COVER" : i === totalPages - 1 ? "BACK_COVER" : "STORY",
      intent: `Page ${i + 1} of the demo plan`,
    })),
  }),
  echo: (input) => ({ echoed: input }),

  advise: ({ idea = "", categories = [] }) => {
    const words = String(idea).toLowerCase();
    const wants = /story|bedtime|adventure|rabbit|fox|dragon|friend/.test(words)
      ? ["STORYBOOK"]
      : /color|colour/.test(words)
        ? ["COLORING_CHILD", "KIDS_COLORING_BOOK"]
        : ["PRESCHOOL_WORKBOOK"];
    const key =
      categories.find((c) => wants.includes(c.key))?.key ??
      categories[0]?.key ??
      "PRESCHOOL_WORKBOOK";
    return {
      category: key,
      title: "A Little Light",
      subtitle: "Demo suggestion",
      ageMin: 4,
      ageMax: 7,
      language: "en",
      palette: ["mint", "yellow", "coral"],
      learningObjectives: [],
      additionalPages: [],
      rationale:
        "Demo suggestion: no model was asked. It picks from your idea's keywords.",
    };
  },

  recommend: ({ brief = {}, categories = [] }) => ({
    title: brief.title ?? "A Little Light",
    category:
      brief.category && brief.category !== "AUTO"
        ? brief.category
        : (categories[0]?.key ?? "STORYBOOK"),
    ageMin: brief.ageMin ?? 4,
    ageMax: brief.ageMax ?? 7,
    artDirection: {
      style: brief.artDirection?.style ?? "soft watercolour",
      palette: brief.artDirection?.palette ?? "warm woodland",
    },
    structureNote: "Cover, story pages and a back cover.",
    assumptions: ["Demo recommendation: no model was asked."],
  }),

  blueprint: ({ brief = {}, fix, requiredTypes = null }) => {
    if (requiredTypes) {
      const subjects = [
        "a smiling cow",
        "a cheerful pig",
        "a fluffy sheep",
        "a proud rooster",
        "a friendly duck",
        "a happy horse",
        "a curious goat",
        "a sleepy cat",
        "a playful puppy",
        "a little chick",
        "a big red barn",
        "a tractor in a field",
        "a hen with her eggs",
        "a bunny in the grass",
        "a donkey with long ears",
        "a turkey with a fan tail",
        "a farm dog",
        "a scarecrow",
        "a basket of apples",
        "a sunflower",
      ];
      let n = 0;
      return {
        title: brief.title ?? "My Coloring Book",
        summary: `Demo coloring book for: ${String(brief.prompt ?? "").slice(0, 120)}`,
        narrativeArc:
          "A set of simple pictures to colour, one subject on each page.",
        visualStyle: "clean black outlines on white",
        characters: [],
        pages: requiredTypes.map((type, i) => {
          const subject =
            type === "COLORING"
              ? subjects[n % subjects.length] +
                (n >= subjects.length
                  ? ` number ${Math.floor(n / subjects.length) + 1}`
                  : "")
              : "";
          if (type === "COLORING") n++;
          return {
            id: `p${String(i + 1).padStart(2, "0")}`,
            order: i + 1,
            type,
            intent:
              type === "COLORING"
                ? `Picture ${n}: ${subject}`
                : type === "BLANK"
                  ? "Blank page"
                  : type === "FRONT_COVER"
                    ? "Cover with the title"
                    : type === "BACK_COVER"
                      ? "Back cover summary"
                      : "Copyright page",
            objective: "",
            artBrief:
              type === "COLORING"
                ? subject
                : type === "FRONT_COVER"
                  ? "A bright, colourful cover picture of the book's theme, no lettering."
                  : type === "BACK_COVER"
                    ? "A calm, simple closing picture that matches the theme, with room for text, no lettering."
                    : "",
          };
        }),
        assumptions: fix ? ["Corrected after feedback."] : [],
      };
    }
    const pageTypeFor = ({ i, total, workbook }) => {
      if (i === 0) return "FRONT_COVER";
      if (i === total - 1) return "BACK_COVER";
      if (!workbook) return "STORY";
      if (total >= 8 && i === 1) return "TITLE";
      if (total >= 8 && i === 2) return "PARENT_GUIDE";
      if (total >= 8 && i === total - 2) return "ANSWER_KEY";
      return ["TRACING", "TRACING", "COUNTING", "MATCHING"][(i - 3 + 400) % 4];
    };
    const total = brief.totalPages ?? 4;
    const workbook = /WORKBOOK|ACTIVITY|BUSY/.test(brief.category ?? "");
    const id = (n) => `p${String(n).padStart(2, "0")}`;
    return {
      title: brief.title ?? "Milo and the Little Light",
      summary: `Demo plan for: ${String(brief.prompt ?? "").slice(0, 120)}`,
      narrativeArc: "Beginning, a small problem, a brave step, a calm ending.",
      visualStyle: brief.artDirection?.style ?? "soft watercolour",
      characters: [
        {
          id: "milo",
          name: "Milo",
          description:
            "A small grey rabbit with a yellow scarf and a tiny lantern.",
        },
      ],
      pages: Array.from({ length: total }, (_, i) => ({
        id: id(i + 1),
        order: i + 1,
        type: pageTypeFor({ i, total, workbook }),
        intent:
          i === 0
            ? "Cover with the title"
            : i === total - 1
              ? "Back cover summary"
              : `Page ${i + 1}: the story moves forward`,
        objective: workbook ? "Practise one small skill" : "",
        artBrief: `Original artwork of Milo for page ${i + 1}, no lettering.`,
      })),
      assumptions: fix ? ["Corrected after feedback."] : [],
    };
  },

  rewrite: ({ current = "", instruction = "" }) => ({
    options: ["A gentler way", "A bolder way", "A shorter way"].map(
      (tone, i) => ({
        text: `${tone}: ${String(current).slice(0, 80)}${instruction ? ` (${instruction})` : ""} [version ${i + 1}]`,
      }),
    ),
  }),

  artbible: ({ blueprint = {}, pagesNeedingArt = [] }) => ({
    style: blueprint.visualStyle ?? "soft watercolour",
    palette: [
      { name: "Cream", hex: "#FFF9E8" },
      { name: "Sky", hex: "#8FD3F4" },
      { name: "Leaf", hex: "#7BC67B" },
      { name: "Sun", hex: "#FFC93C" },
    ],
    rules: ["Soft rounded shapes", "Gentle lighting"],
    environments: [
      {
        id: "meadow",
        name: "Meadow",
        description: "A sunny meadow with tall grass and small flowers.",
      },
    ],
    characters: (blueprint.characters ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      physicalTraits: c.description,
      clothing: "a yellow scarf",
      colors: ["grey", "yellow"],
      poses: ["standing", "walking"],
      sheetPrompt: `Character reference sheet of ${c.name}: ${c.description}. Neutral background, front, side and three-quarter views.`,
    })),
    scenes: pagesNeedingArt.map((id) => ({
      pageId: id,
      prompt: `${(blueprint.pages ?? []).find((p) => p.id === id)?.artBrief ?? "A gentle scene."}`,
      aspectRatio: "3:4",
      safeTextArea: "bottom",
      characterIds: (blueprint.characters ?? []).slice(0, 1).map((c) => c.id),
      environmentId: "meadow",
    })),
  }),

  manuscript: ({ pageIds = [], blueprint = {} }) => ({
    pages: pageIds.map((pid) => {
      const bp = (blueprint.pages ?? []).find((p) => p.id === pid) ?? {};
      const cover = bp.type === "FRONT_COVER" || bp.type === "BACK_COVER";
      return {
        id: pid,
        title: cover
          ? "Milo and the Little Light"
          : bp.type === "PARENT_GUIDE"
            ? "Notes for parents"
            : bp.type === "ANSWER_KEY"
              ? "Answer key"
              : bp.type === "TITLE"
                ? "Milo and the Little Light"
                : "",
        text: cover
          ? bp.type === "BACK_COVER"
            ? "A gentle bedtime story about courage."
            : ""
          : /^(TRACING|COUNTING|MATCHING|ACTIVITY|PUZZLE|ANSWER_KEY|TITLE)$/.test(
                bp.type,
              )
            ? ""
            : bp.type === "PARENT_GUIDE"
              ? "Sit with your child, praise effort, and let them stop when they are tired."
              : `Milo took a small step. ${bp.intent ?? ""}`.trim(),
        instructions: "",
        items: [],
      };
    }),
  }),
};

/**
 * Mock adapter. Zero network, zero cost, same contract as the live adapter.
 * Tests can inject failures with failNext() to exercise error handling.
 */
export function createMockAdapter() {
  const pendingFailures = [];
  const calls = [];

  const maybeFail = () => {
    const failure = pendingFailures.shift();
    if (failure)
      throw new AdapterError(
        failure.code,
        failure.message ?? `Injected ${failure.code}`,
        { retryable: !!failure.retryable },
      );
  };

  return {
    provider: PROVIDER,
    calls,

    /** Make the next call fail. Example: failNext({ code: "QUOTA", retryable: true }) */
    failNext(failure) {
      pendingFailures.push(failure);
    },

    async generateStructured({
      task,
      schema,
      input = {},
      promptVersion = "v1",
      model = MODEL,
    }) {
      calls.push({ kind: "structured", task });
      maybeFail();
      const make = FIXTURES[task];
      if (!make)
        throw new AdapterError(
          "UNSUPPORTED_INPUT",
          `The mock adapter has no fixture for task "${task}"`,
        );
      const data = make(input);
      // Always validate provider output independently, like the live adapter will.
      const checked = schema ? schema.safeParse(data) : { success: true, data };
      if (!checked.success)
        throw new AdapterError(
          "INVALID_JSON",
          `Output failed validation: ${checked.error.message}`,
        );
      return {
        data: checked.data,
        usage: {
          inputTokens: JSON.stringify(input).length,
          outputTokens: JSON.stringify(data).length,
          images: 0,
        },
        provider: PROVIDER,
        model,
        requestId: `mock-${randomUUID()}`,
        promptVersion,
      };
    },

    async generateImage({
      prompt,
      references = [],
      aspectRatio = "1:1",
      resolution = 512,
      model = MODEL,
    }) {
      calls.push({ kind: "image", prompt });
      maybeFail();
      if (typeof prompt !== "string" || !prompt.trim())
        throw new AdapterError(
          "UNSUPPORTED_INPUT",
          "An image prompt is required",
        );
      const img = await drawPlaceholder(`${prompt}|${references.length}`, {
        aspectRatio,
        resolution,
      });
      return {
        bytes: img.bytes,
        mimeType: "image/png",
        width: img.width,
        height: img.height,
        usage: { inputTokens: 0, outputTokens: 0, images: 1 }, // priced per picture, like the live adapter
        provider: PROVIDER,
        model,
        requestId: `mock-${randomUUID()}`,
      };
    },

    async editImage({ sourceAsset, prompt, model = MODEL }) {
      calls.push({ kind: "edit", prompt });
      maybeFail();
      if (!sourceAsset?.bytes)
        throw new AdapterError(
          "UNSUPPORTED_INPUT",
          "editImage needs sourceAsset.bytes",
        );
      const meta = await sharp(sourceAsset.bytes).metadata();
      // A visible change: the mock "edit" is a hue shift of the source.
      const shift = (hashOf(prompt ?? "")[1] / 255) * 180;
      const d = hashOf(prompt ?? "");
      const mark = `<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}"><circle cx="${Math.round((0.15 + (d[2] / 255) * 0.7) * meta.width)}" cy="${Math.round((0.1 + (d[3] / 255) * 0.15) * meta.height)}" r="${Math.round(Math.min(meta.width, meta.height) * 0.05)}" fill="none" stroke="#000" stroke-width="${Math.max(4, Math.round(meta.width / 100))}"/></svg>`;
      const bytes = await sharp(sourceAsset.bytes)
        .modulate({ hue: Math.round(shift) })
        .composite([{ input: Buffer.from(mark) }])
        .png()
        .toBuffer();
      return {
        bytes,
        mimeType: "image/png",
        width: meta.width,
        height: meta.height,
        usage: { inputTokens: 0, outputTokens: 0, images: 1 },
        provider: PROVIDER,
        model,
        requestId: `mock-${randomUUID()}`,
      };
    },
  };
}

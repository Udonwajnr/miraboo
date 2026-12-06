import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEnv, redactEnv, briefSchema, pageSchema, sceneSchema } from "../src/index.js";

const goodSecret = "a-long-local-secret-value";

test("demo mode needs no credentials", () => {
  const env = loadEnv({ SESSION_SECRET: goodSecret });
  assert.equal(env.AI_MODE, "demo");
  assert.equal(env.PORT, 4000);
  assert.equal(env.GEMINI_API_KEY, undefined);
});

test("live mode rejects missing required config and lists every gap", () => {
  assert.throws(
    () => loadEnv({ SESSION_SECRET: goodSecret, AI_MODE: "live" }),
    (err) =>
      err.message.includes("GEMINI_API_KEY") &&
      err.message.includes("TEXT_MODEL") &&
      err.message.includes("GEMINI_IMAGE_MODEL") &&
      err.message.includes("AI_IMAGE_COST_USD"),
  );
});

test("live mode accepts a complete config", () => {
  const env = loadEnv({
    SESSION_SECRET: goodSecret,
    AI_MODE: "live",
    GEMINI_API_KEY: "k",
    TEXT_MODEL: "text-model-id",
    GEMINI_IMAGE_MODEL: "image-model-id",
    AI_TEXT_COST_USD: "0.5",
    AI_IMAGE_COST_USD: "0.04",
  });
  assert.equal(env.AI_IMAGE_COST_USD, 0.04);
});

test("short session secret is rejected", () => {
  assert.throws(() => loadEnv({ SESSION_SECRET: "short" }), /SESSION_SECRET/);
});

test("redactEnv hides secrets", () => {
  const env = loadEnv({ SESSION_SECRET: goodSecret, GEMINI_API_KEY: "abc" });
  const safe = redactEnv(env);
  assert.equal(safe.SESSION_SECRET, "[redacted]");
  assert.equal(safe.GEMINI_API_KEY, "[redacted]");
});

const milo = {
  prompt: "A rabbit discovers courage at bedtime",
  title: "Milo and the Little Light",
  category: "STORYBOOK",
  ageMin: 4,
  ageMax: 7,
  totalPages: 32,
  artDirection: { style: "watercolor", palette: "woodland" },
  budgetUsd: 5,
};

test("the Milo brief validates and gets defaults", () => {
  const brief = briefSchema.parse(milo);
  assert.equal(brief.pageSize, "A4");
  assert.equal(brief.mode, "guided");
  assert.deepEqual(brief.referenceAssetIds, []);
});

test("brief rejects inverted age range and zero budget", () => {
  assert.equal(briefSchema.safeParse({ ...milo, ageMin: 8, ageMax: 5 }).success, false);
  assert.equal(briefSchema.safeParse({ ...milo, budgetUsd: 0 }).success, false);
});

const page = {
  id: "p03",
  order: 3,
  type: "STORY",
  content: { text: "Milo held his little lantern." },
  scene: {
    widthMm: 210,
    heightMm: 297,
    background: "#FFF9E8",
    elements: [
      { id: "img1", type: "image", assetId: "a1", x: 10, y: 10, w: 190, h: 170, zIndex: 1 },
      {
        id: "txt1",
        type: "text",
        text: "Milo held his little lantern.",
        x: 15,
        y: 190,
        w: 180,
        h: 40,
        fontFamily: "Lora",
        fontSizePt: 18,
        align: "center",
        lineHeight: 1.4,
        zIndex: 2,
      },
    ],
  },
};

test("the spec's example page parses, with defaults filled in", () => {
  const parsed = pageSchema.parse(page);
  assert.equal(parsed.revision, 1);
  assert.equal(parsed.scene.elements[0].locked, false);
  assert.equal(parsed.scene.elements[1].override, false);
});

test("duplicate element ids are rejected", () => {
  const bad = structuredClone(page.scene);
  bad.elements[1].id = "img1";
  assert.equal(sceneSchema.safeParse(bad).success, false);
});

test("unknown element types and bad geometry are rejected", () => {
  const bad = structuredClone(page.scene);
  bad.elements.push({ id: "x", type: "banana", x: 0, y: 0, w: 1, h: 1 });
  assert.equal(sceneSchema.safeParse(bad).success, false);
  const zero = structuredClone(page.scene);
  zero.elements[0].w = 0;
  assert.equal(sceneSchema.safeParse(zero).success, false);
});

test("group elements nest other elements", () => {
  const scene = structuredClone(page.scene);
  scene.elements.push({
    id: "g1",
    type: "group",
    x: 0,
    y: 0,
    w: 50,
    h: 50,
    children: [{ id: "s1", type: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10 }],
  });
  assert.equal(sceneSchema.safeParse(scene).success, true);
});

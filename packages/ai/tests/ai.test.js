import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { z } from "zod";
import {
  createAdapter,
  createMockAdapter,
  assertImageResult,
  assertStructuredResult,
  AdapterError,
  estimateCostMicros,
  microsToUsd,
  usdToMicros,
  ratesFromEnv,
} from "../src/index.js";

test("structured output satisfies the adapter contract and the caller's schema", async () => {
  const ai = createMockAdapter();
  const schema = z.object({ title: z.string(), pages: z.array(z.object({ order: z.number() })).length(4) });
  const result = assertStructuredResult(
    await ai.generateStructured({ task: "outline", schema, input: { totalPages: 4, title: "Milo" } }),
  );
  assert.equal(result.provider, "mock");
  assert.equal(result.data.pages.length, 4);
  assert.equal(result.data.pages[0].type ?? "FRONT_COVER", "FRONT_COVER");
});

test("output that fails the schema is rejected, not passed along", async () => {
  const ai = createMockAdapter();
  const strict = z.object({ pages: z.array(z.unknown()).length(99) });
  await assert.rejects(
    () => ai.generateStructured({ task: "outline", schema: strict, input: { totalPages: 4 } }),
    (e) => e instanceof AdapterError && e.code === "INVALID_JSON",
  );
});

test("an unknown task is an explicit error", async () => {
  const ai = createMockAdapter();
  await assert.rejects(() => ai.generateStructured({ task: "mystery", input: {} }), (e) => e.code === "UNSUPPORTED_INPUT");
});

test("images are real PNG bytes with the stated size, and deterministic per prompt", async () => {
  const ai = createMockAdapter();
  const a = assertImageResult(await ai.generateImage({ prompt: "Milo in the forest", aspectRatio: "3:4", resolution: 400 }));
  const meta = await sharp(a.bytes).metadata();
  assert.equal(meta.format, "png");
  assert.equal(meta.width, a.width);
  assert.equal(meta.height, a.height);
  assert.equal(a.height, 400);
  assert.equal(a.width, 300);
  const b = await ai.generateImage({ prompt: "Milo in the forest", aspectRatio: "3:4", resolution: 400 });
  const c = await ai.generateImage({ prompt: "A different prompt", aspectRatio: "3:4", resolution: 400 });
  assert.deepEqual(a.bytes, b.bytes);
  assert.notDeepEqual(a.bytes, c.bytes);
});

test("unsupported aspect ratio is caught before anything is generated", async () => {
  const ai = createMockAdapter();
  await assert.rejects(() => ai.generateImage({ prompt: "x", aspectRatio: "7:5" }), (e) => e.code === "UNSUPPORTED_INPUT");
});

test("editImage returns a changed image of the same size", async () => {
  const ai = createMockAdapter();
  const source = await ai.generateImage({ prompt: "Milo", resolution: 256 });
  const edited = assertImageResult(await ai.editImage({ sourceAsset: source, prompt: "make it warmer" }));
  assert.equal(edited.width, source.width);
  assert.notDeepEqual(edited.bytes, source.bytes);
});

test("failNext injects retryable and non-retryable errors once", async () => {
  const ai = createMockAdapter();
  ai.failNext({ code: "QUOTA", retryable: true });
  await assert.rejects(() => ai.generateImage({ prompt: "x" }), (e) => e.code === "QUOTA" && e.retryable === true);
  const ok = await ai.generateImage({ prompt: "x" });
  assert.equal(ok.usage.images, 1);
  ai.failNext({ code: "SAFETY" });
  await assert.rejects(() => ai.generateStructured({ task: "echo" }), (e) => e.code === "SAFETY" && e.retryable === false);
});

test("createAdapter gives the mock in demo mode and Gemini in live mode", async () => {
  assert.equal(createAdapter({ AI_MODE: "demo" }).provider, "mock");
  const live = createAdapter({ AI_MODE: "live", GEMINI_API_KEY: "fake-key", TEXT_MODEL: "text-model", GEMINI_IMAGE_MODEL: "image-model" });
  assert.equal(live.provider, "gemini");
  assert.throws(() => createAdapter({ AI_MODE: "live", TEXT_MODEL: "text-model" }), /GEMINI_API_KEY/);
  await assert.rejects(() => live.generateImage({ prompt: " " }), (e) => e.code === "UNSUPPORTED_INPUT"); // refused before any network call
});

test("the spec's cost example: 30 images at $0.04 plus $0.50 text is $1.70", () => {
  // $0.50 of text at $1 per million tokens is 500,000 tokens.
  const micros = estimateCostMicros({ textTokens: 500_000, images: 30 }, { textUsdPerMillionTokens: 1, imageUsdPerImage: 0.04 });
  assert.equal(micros, 1_700_000);
  assert.equal(microsToUsd(micros), 1.7);
});

test("money conversion is exact and demo mode always costs zero", () => {
  assert.equal(usdToMicros(0.1 + 0.2), 300000);
  const rates = ratesFromEnv({ AI_MODE: "demo", AI_IMAGE_COST_USD: 5 });
  assert.equal(estimateCostMicros({ textTokens: 1e9, images: 1000 }, rates), 0);
  assert.throws(() => estimateCostMicros({ images: 1 }, {}), /Rates are required/);
});

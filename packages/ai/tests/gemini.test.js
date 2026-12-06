import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { blueprintSchema } from "@mirabo/contracts";
import { createGeminiAdapter, mapProviderError, createMockAdapter, planBlueprint, writeManuscript, recommendBrief, createLedger, AdapterError } from "../src/index.js";

/** A fake of the Gemini client: each call returns (or throws) the next scripted reply. */
function fakeClient(script) {
  const calls = [];
  return {
    calls,
    models: {
      async generateContent(req) {
        calls.push(req);
        const next = script.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    },
  };
}
const reply = (obj, usage = { promptTokenCount: 100, candidatesTokenCount: 50 }, extra = {}) => ({
  text: typeof obj === "string" ? obj : JSON.stringify(obj),
  usageMetadata: usage,
  candidates: [{ finishReason: "STOP" }],
  ...extra,
});
const schema = z.object({ title: z.string(), n: z.number() });
const make = (client, opts = {}) => createGeminiAdapter({ client, textModel: "text-model", ...opts });
const args = { task: "recommend", schema, input: { hello: "world" } };

test("a valid answer is returned with usage, model and prompt version", async () => {
  const client = fakeClient([reply({ title: "T", n: 1 }, { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 10 })]);
  const r = await make(client).generateStructured(args);
  assert.deepEqual(r.data, { title: "T", n: 1 });
  assert.deepEqual(r.usage, { inputTokens: 120, outputTokens: 40, images: 0 });
  assert.equal(r.provider, "gemini");
  assert.equal(r.model, "text-model");
  assert.equal(r.promptVersion, "recommend-v1");
});

test("the request asks for JSON, sends a schema and the system prompt, and never the API key", async () => {
  const client = fakeClient([reply({ title: "T", n: 1 })]);
  await make(client, { apiKey: "AIzaSECRETSECRETSECRETSECRET" }).generateStructured(args);
  const req = client.calls[0];
  assert.equal(req.config.responseMimeType, "application/json");
  assert.equal(req.config.responseJsonSchema.type, "object");
  assert.ok(req.config.systemInstruction.includes("publishing editor"));
  assert.ok(!JSON.stringify(req).includes("SECRET"));
});

test("invalid JSON gets one repair attempt, and both calls are charged", async () => {
  const client = fakeClient([reply("not json at all"), reply({ title: "Fixed", n: 2 })]);
  const r = await make(client).generateStructured(args);
  assert.equal(r.data.title, "Fixed");
  assert.equal(client.calls.length, 2);
  assert.equal(r.usage.inputTokens, 200);
  assert.ok(JSON.stringify(client.calls[1].contents).includes("rejected"));
});

test("output that breaks the schema fails after the repair, with usage attached", async () => {
  const client = fakeClient([reply({ title: 5 }), reply({ title: 6 })]);
  await assert.rejects(() => make(client).generateStructured(args), (e) => e.code === "INVALID_JSON" && e.retryable === false && e.usage.inputTokens === 200);
});

test("a fenced JSON answer is accepted", async () => {
  const client = fakeClient([reply("```json\n{\"title\":\"T\",\"n\":3}\n```")]);
  assert.equal((await make(client).generateStructured(args)).data.n, 3);
});

test("a safety block is not retryable", async () => {
  const client = fakeClient([{ text: "", usageMetadata: { promptTokenCount: 10 }, candidates: [{ finishReason: "SAFETY" }] }]);
  await assert.rejects(() => make(client).generateStructured(args), (e) => e.code === "SAFETY" && e.retryable === false);
});

test("a cut-off answer says so", async () => {
  const client = fakeClient([{ text: "{\"title\":", usageMetadata: {}, candidates: [{ finishReason: "MAX_TOKENS" }] }]);
  await assert.rejects(() => make(client).generateStructured(args), (e) => e.code === "INVALID_JSON" && /cut off/.test(e.message));
});

test("provider errors map to retryable or not, and never leak a key", () => {
  assert.deepEqual([mapProviderError({ status: 429 }).code, mapProviderError({ status: 429 }).retryable], ["QUOTA", true]);
  assert.deepEqual([mapProviderError({ status: 503 }).code, mapProviderError({ status: 503 }).retryable], ["PROVIDER_ERROR", true]);
  assert.deepEqual([mapProviderError({ status: 401 }).code, mapProviderError({ status: 401 }).retryable], ["AUTH_ERROR", false]);
  assert.equal(mapProviderError(new Error("request timed out")).retryable, true);
  assert.equal(mapProviderError(new Error("fetch failed")).code, "NETWORK");
  const leaked = mapProviderError({ status: 400, message: "bad key AIzaSyAbcdefghijklmnopqrstuvwx in request" });
  assert.ok(!leaked.message.includes("AIzaSy"));
});

test("an unknown task or a missing schema is refused before any call", async () => {
  const client = fakeClient([]);
  const ai = make(client);
  await assert.rejects(() => ai.generateStructured({ task: "nope", schema, input: {} }), (e) => e.code === "UNSUPPORTED_INPUT");
  await assert.rejects(() => ai.generateStructured({ task: "recommend", input: {} }), (e) => e.code === "UNSUPPORTED_INPUT");
  assert.equal(client.calls.length, 0);
});

test("the blueprint schema converts to a JSON schema the provider can take", async () => {
  const client = fakeClient([reply({})]);
  await make(client, { maxRepairs: 0 }).generateStructured({ task: "blueprint", schema: blueprintSchema, input: {} }).catch(() => {});
  const js = client.calls[0].config.responseJsonSchema;
  assert.equal(js.properties.pages.type, "array");
  assert.ok(!JSON.stringify(js).includes("$ref"), "no $ref, models handle inline schemas best");
});

// ---- planning with the mock adapter ---------------------------------------------------

const brief = { prompt: "A rabbit discovers courage", totalPages: 6, category: "STORYBOOK", ageMin: 4, ageMax: 7, language: "en", locale: "en-US", artDirection: { style: "watercolour" } };

test("the planner returns exactly the requested number of pages with covers at the ends", async () => {
  const bp = await planBlueprint({ adapter: createMockAdapter(), brief });
  assert.equal(bp.pages.length, 6);
  assert.equal(bp.pages[0].type, "FRONT_COVER");
  assert.equal(bp.pages.at(-1).type, "BACK_COVER");
});

test("a plan with the wrong page count is sent back once, then accepted if fixed", async () => {
  const mock = createMockAdapter();
  const real = mock.generateStructured.bind(mock);
  let n = 0;
  mock.generateStructured = async (a) => {
    const r = await real(a);
    if (a.task === "blueprint" && n++ === 0) r.data.pages.pop(); // first answer is one page short
    return r;
  };
  const seen = [];
  const bp = await planBlueprint({ adapter: mock, brief, onUsage: (e) => seen.push(e) });
  assert.equal(bp.pages.length, 6);
  assert.equal(seen.length, 2, "both calls reported, so both are charged");
});

test("a plan that stays wrong fails visibly instead of being accepted", async () => {
  const mock = createMockAdapter();
  const real = mock.generateStructured.bind(mock);
  mock.generateStructured = async (a) => {
    const r = await real(a);
    if (a.task === "blueprint") r.data.pages.pop();
    return r;
  };
  await assert.rejects(() => planBlueprint({ adapter: mock, brief }), (e) => e.code === "INVALID_JSON" && /exactly 6/.test(e.message));
});

test("the manuscript covers exactly the requested pages", async () => {
  const mock = createMockAdapter();
  const bp = await planBlueprint({ adapter: mock, brief });
  const pages = await writeManuscript({ adapter: mock, brief, blueprint: bp, pageIds: ["p02", "p03"] });
  assert.deepEqual(pages.map((p) => p.id), ["p02", "p03"]);
  assert.ok(pages.every((p) => p.text.length > 0));
});

test("a recommendation for a disabled category is rejected", async () => {
  const mock = createMockAdapter();
  await assert.rejects(
    () => recommendBrief({ adapter: mock, brief: { ...brief, category: "STORYBOOK" }, categories: [{ key: "PRESCHOOL_WORKBOOK", name: "W" }] }),
    (e) => e.code === "INVALID_JSON",
  );
});

test("the ledger records cost, charges failed calls and stops when the budget is gone", async () => {
  const rows = [];
  let spent = 0;
  const book = { id: "b1", workspaceId: "w1", budget: { limitMicros: 1000, spentMicros: 0 } };
  const repos = {
    usage: { record: async (r) => rows.push(r) },
    books: { getById: async () => ({ ...book, budget: { ...book.budget, spentMicros: spent } }), settle: async (_id, _res, actual) => { spent += actual; } },
  };
  const ledger = createLedger({ repos, rates: { textUsdPerMillionTokens: 2, imageUsdPerImage: 0.04 } });
  const cost = await ledger.record({ book, args: { task: "blueprint", input: { a: 1 } }, result: { usage: { inputTokens: 400_000, outputTokens: 100_000, images: 0 }, provider: "gemini", model: "m", requestId: "r1", promptVersion: "blueprint-v1" } });
  assert.equal(cost, 1_000_000);
  assert.equal(rows[0].promptVersion, "blueprint-v1");
  assert.equal(rows[0].inputHash.length, 64);

  await ledger.record({ book, args: { task: "manuscript", input: {} }, error: Object.assign(new AdapterError("INVALID_JSON", "bad"), { usage: { inputTokens: 1000, outputTokens: 0, images: 0 } }) });
  assert.equal(rows[1].ok, false);
  assert.ok(spent > 1_000_000, "the failed call was charged");
  await assert.rejects(() => ledger.assertBudget("b1"), (e) => e.code === "BUDGET_EXCEEDED");
});

// ---- images ------------------------------------------------------------------------------

import sharp from "sharp";
import { planArtBible, makeImage, composeImagePrompt } from "../src/index.js";
import { checkArtBible } from "@mirabo/contracts";

const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: "#88aa55" } }).png().toBuffer();
const imageReply = (bytes = png, extra = {}) => ({
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: "here" }, { inlineData: { mimeType: "image/png", data: bytes.toString("base64") } }] } }],
  usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 1290 },
  ...extra,
});
const imageAdapter = (client) => createGeminiAdapter({ client, textModel: "text-model", imageModel: "image-model" });

test("an image comes back with its real size and is priced per picture, not per token", async () => {
  const client = fakeClient([imageReply()]);
  const r = await imageAdapter(client).generateImage({ prompt: "a rabbit", aspectRatio: "3:4" });
  assert.equal(r.width, 64);
  assert.equal(r.height, 96);
  assert.equal(r.mimeType, "image/png");
  assert.deepEqual(r.usage, { inputTokens: 0, outputTokens: 0, images: 1 });
  assert.equal(r.model, "image-model");
  const cfg = client.calls[0].config;
  assert.deepEqual(cfg.responseModalities, ["IMAGE"]);
  assert.equal(cfg.imageConfig.aspectRatio, "3:4");
});

test("reference images go first as inline data, then the prompt", async () => {
  const client = fakeClient([imageReply()]);
  await imageAdapter(client).generateImage({ prompt: "scene", references: [{ bytes: png, mimeType: "image/png" }] });
  const parts = client.calls[0].contents[0].parts;
  assert.ok(parts[0].inlineData.data.length > 10);
  assert.equal(parts.at(-1).text, "scene");
});

test("bad image input is refused before any paid call", async () => {
  const client = fakeClient([]);
  const ai = imageAdapter(client);
  await assert.rejects(() => ai.generateImage({ prompt: "x", aspectRatio: "7:5" }), (e) => e.code === "UNSUPPORTED_INPUT");
  await assert.rejects(() => ai.generateImage({ prompt: " " }), (e) => e.code === "UNSUPPORTED_INPUT");
  const four = Array.from({ length: 4 }, () => ({ bytes: png }));
  await assert.rejects(() => ai.generateImage({ prompt: "x", references: four }), (e) => e.code === "UNSUPPORTED_INPUT");
  assert.equal(client.calls.length, 0);
});

test("a text-only reply is a retryable NO_IMAGE; a safety block is not retryable", async () => {
  const textOnly = { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "I cannot" }] } }], usageMetadata: { promptTokenCount: 50 } };
  await assert.rejects(() => imageAdapter(fakeClient([textOnly])).generateImage({ prompt: "x" }), (e) => e.code === "NO_IMAGE" && e.retryable === true && e.usage.inputTokens === 50);
  const blocked = { candidates: [{ finishReason: "IMAGE_SAFETY" }], usageMetadata: {} };
  await assert.rejects(() => imageAdapter(fakeClient([blocked])).generateImage({ prompt: "x" }), (e) => e.code === "SAFETY" && e.retryable === false);
});

test("corrupt image bytes are not accepted", async () => {
  const bad = imageReply(Buffer.from("not an image"));
  await assert.rejects(() => imageAdapter(fakeClient([bad])).generateImage({ prompt: "x" }), (e) => e.code === "NO_IMAGE");
});

test("editImage sends the source first and needs its bytes", async () => {
  const client = fakeClient([imageReply()]);
  const ai = imageAdapter(client);
  await ai.editImage({ sourceAsset: { bytes: png }, prompt: "make the sky pink" });
  assert.ok(client.calls[0].contents[0].parts[0].inlineData);
  await assert.rejects(() => ai.editImage({ prompt: "x" }), (e) => e.code === "UNSUPPORTED_INPUT");
});

// ---- art bible ---------------------------------------------------------------------------

const planFor = () => planBlueprint({ adapter: createMockAdapter(), brief });

test("the art bible has one scene for every illustrated page and none for others", async () => {
  const blueprint = await planFor();
  const bible = await planArtBible({ adapter: createMockAdapter(), brief, blueprint });
  assert.deepEqual(checkArtBible(bible, blueprint), []);
  const needs = blueprint.pages.filter((p) => ["FRONT_COVER", "BACK_COVER", "STORY", "COLORING"].includes(p.type)).map((p) => p.id);
  assert.deepEqual(bible.scenes.map((s) => s.pageId), needs);
});

test("an art bible that misses a page or invents a character is caught", async () => {
  const blueprint = await planFor();
  const good = await planArtBible({ adapter: createMockAdapter(), brief, blueprint });
  const missing = { ...good, scenes: good.scenes.slice(1) };
  assert.match(checkArtBible(missing, blueprint).join(" "), /Missing scenes/);
  const ghost = { ...good, scenes: good.scenes.map((s, i) => (i === 0 ? { ...s, characterIds: ["nobody"] } : s)) };
  assert.match(checkArtBible(ghost, blueprint).join(" "), /unknown character nobody/);
});

test("a wrong art bible is sent back once, then fails visibly if still wrong", async () => {
  const blueprint = await planFor();
  const mock = createMockAdapter();
  const real = mock.generateStructured.bind(mock);
  mock.generateStructured = async (a) => {
    const r = await real(a);
    if (a.task === "artbible") r.data.scenes.pop();
    return r;
  };
  await assert.rejects(() => planArtBible({ adapter: mock, brief, blueprint }), (e) => e.code === "INVALID_JSON" && /Missing scenes/.test(e.message));
  assert.equal(mock.calls.filter((c) => c.task === "artbible").length, 2);
});

test("the image prompt carries style, palette, the characters and the no-text rule", async () => {
  const blueprint = await planFor();
  const bible = await planArtBible({ adapter: createMockAdapter(), brief, blueprint });
  const scene = bible.scenes[1];
  const text = composeImagePrompt({ artBible: bible, scene, characters: bible.characters });
  assert.ok(text.includes(bible.style));
  assert.ok(text.includes(bible.palette[0].hex));
  assert.ok(text.includes(bible.characters[0].name));
  assert.match(text, /No text, no lettering/);
  assert.match(text, /calm and uncluttered/);
});

test("makeImage reports every call, including failures, to the ledger hook", async () => {
  const mock = createMockAdapter();
  const seen = [];
  await makeImage({ adapter: mock, prompt: "a fox", aspectRatio: "1:1", resolution: 256, onUsage: (e) => seen.push(e) });
  mock.failNext({ code: "SAFETY", retryable: false });
  await assert.rejects(() => makeImage({ adapter: mock, prompt: "a fox", aspectRatio: "1:1", resolution: 256, onUsage: (e) => seen.push(e) }));
  assert.equal(seen.length, 2);
  assert.ok(seen[0].result && seen[1].error);
  assert.equal(seen[0].args.task, "image");
});

test("the schema sent to Gemini keeps the shape but drops the limits that make it 'too complex'", async () => {
  const { slimSchema } = await import("../src/schema.js");
  const { zodToJsonSchema } = await import("zod-to-json-schema");
  const { blueprintSchema, manuscriptBatchSchema } = await import("@mirabo/contracts");
  const { artBibleSchema } = await import("../src/planning.js").then((m) => m).catch(() => ({}));
  for (const schema of [blueprintSchema, manuscriptBatchSchema, artBibleSchema].filter(Boolean)) {
    const full = zodToJsonSchema(schema, { $refStrategy: "none", target: "jsonSchema7" });
    const slim = JSON.stringify(slimSchema(full));
    for (const word of ["maxItems", "minItems", "maxLength", "minLength", "pattern"]) assert.ok(!slim.includes(`"${word}"`), `${word} removed`);
    assert.ok(slim.length < JSON.stringify(full).length, "smaller than the full schema");
  }
  const slim = slimSchema(zodToJsonSchema(blueprintSchema, { $refStrategy: "none", target: "jsonSchema7" }));
  assert.deepEqual(slim.required.sort(), ["assumptions", "characters", "narrativeArc", "pages", "summary", "title", "visualStyle"]);
  assert.equal(slim.properties.pages.type, "array");
  assert.ok(JSON.stringify(slim).includes("FRONT_COVER"), "enums stay");
});

test("the request that goes to Gemini carries the slim schema, and Zod still enforces the limits", async () => {
  const limited = z.object({ title: z.string().min(2).max(10), tags: z.array(z.string().max(5)).max(2) });
  const client = fakeClient([reply({ title: "OK title", tags: ["a"] })]);
  await make(client).generateStructured({ task: "recommend", schema: limited, input: {} });
  const sent = JSON.stringify(client.calls[0].config.responseJsonSchema);
  for (const word of ["maxLength", "minLength", "maxItems"]) assert.ok(!sent.includes(word), `${word} not sent`);

  // The answer breaks a limit we did not send: it is caught on our side and repaired once.
  const tooMany = fakeClient([reply({ title: "OK title", tags: ["a", "b", "c"] }), reply({ title: "OK title", tags: ["a"] })]);
  const r = await make(tooMany).generateStructured({ task: "recommend", schema: limited, input: {} });
  assert.deepEqual(r.data.tags, ["a"]);
  assert.equal(tooMany.calls.length, 2, "one repair try was made");
});

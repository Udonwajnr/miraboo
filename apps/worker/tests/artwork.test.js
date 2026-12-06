import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createMemoryRepos, seedRegistry, usdToMicros } from "@mirabo/db";
import { createMockAdapter, createLedger } from "@mirabo/ai";
import { createLocalStorage } from "@mirabo/storage";
import { createOrchestrator } from "../src/orchestrator/orchestrator.js";
import { createHandlers } from "../src/handlers/index.js";

const quiet = { warn() {}, error() {}, log() {} };
const BRIEF = { prompt: "A rabbit discovers courage", category: "STORYBOOK", ageMin: 4, ageMax: 7, language: "en", locale: "en-US", pageSize: "A4", totalPages: 6, artDirection: { style: "watercolour" }, mode: "automatic" };
const STAGES = ["INTERPRET", "BLUEPRINT", "MANUSCRIPT", "ART_BIBLE", "ASSETS"];
const RATES = { textUsdPerMillionTokens: 2, imageUsdPerImage: 0.04 };

async function world({ limitUsd = 5, rates = RATES, stages = STAGES, adapter = createMockAdapter() } = {}) {
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mirabo-art-"));
  const storage = createLocalStorage({ root });
  const user = await repos.users.create({ email: "o@example.com", passwordHash: "h" });
  const ws = await repos.workspaces.create({ name: "W", ownerId: user.id });
  const book = await repos.books.create(ws.id, { title: "Untitled book", brief: BRIEF, limitMicros: usdToMicros(limitUsd) });
  await repos.books.setStatus(book.id, "GENERATING");
  const { job } = await repos.jobs.create({ workspaceId: ws.id, bookId: book.id, revision: 1, idempotencyKey: "key-12345678", kind: "generate", stages, estimatedMicros: 0, reservedMicros: 0 });
  const queue = [];
  const ledger = createLedger({ repos, rates });
  const orch = createOrchestrator({ repos, logger: quiet, random: () => 0, enqueue: async (m) => { queue.push(m); }, handlers: createHandlers({ adapter, repos, ledger, storage, mockDelayMs: 0 }) });
  const drain = async () => { for (let i = 0; queue.length && i < 300; i++) await orch.runStep(queue.shift().payload); };
  const run = async () => { await orch.start(job.id); await drain(); return repos.jobs.getById(job.id); };
  return { repos, ws, book, job, orch, run, drain, storage, adapter, root, ledger };
}

test("the art bible is saved with the outline and covers every illustrated page", async () => {
  const w = await world({ stages: STAGES.slice(0, 4) });
  assert.equal((await w.run()).state, "SUCCEEDED");
  const book = await w.repos.books.getById(w.book.id);
  const bible = book.outline.artBible;
  assert.ok(bible.palette.length >= 3);
  assert.equal(bible.scenes.length, 6, "covers and story pages all get a scene");
  assert.equal(bible.characters.length, 1);
});

test("character sheets are drawn first, then each page uses them as references", async () => {
  const w = await world();
  assert.equal((await w.run()).state, "SUCCEEDED");
  const images = w.adapter.calls.filter((c) => c.kind === "image");
  assert.equal(images.length, 1 + 6, "one character sheet plus six pages");
  assert.match(images[0].prompt, /reference sheet/i);

  const assets = await w.repos.assets.listByBook(w.ws.id, w.book.id);
  assert.equal(assets.filter((a) => a.kind === "CHARACTER_SHEET").length, 1);
  assert.equal(assets.filter((a) => a.kind === "PAGE_ART").length, 6);
});

test("every page gets its picture linked, its text is untouched, and the bytes are real images in storage", async () => {
  const w = await world();
  await w.run();
  const pages = await w.repos.pages.list(w.ws.id, w.book.id);
  for (const p of pages) {
    assert.equal(p.assetIds.length, 1, `page ${p.pageId} has art`);
    assert.equal(p.content.heroAssetId, p.assetIds[0]);
    const asset = await w.repos.assets.get(w.ws.id, p.assetIds[0]);
    const bytes = await w.storage.get(asset.storageKey);
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.width, asset.width);
    assert.equal(asset.reviewStatus, "PENDING", "nothing is approved automatically");
    assert.equal(asset.license, "generated");
  }
  assert.ok(pages[0].content.title.length > 0, "the manuscript text survived");
  assert.ok(pages[2].content.text.length > 0);
});

test("each image is billed and recorded; spent equals the sum of the records", async () => {
  const w = await world();
  await w.run();
  const rows = await w.repos.usage.listByBook(w.ws.id, w.book.id);
  const imageRows = rows.filter((r) => r.kind === "image");
  assert.equal(imageRows.length, 7);
  assert.ok(imageRows.every((r) => r.actualMicros === 40_000 && r.stage === "ASSETS" && r.ok));
  const total = rows.reduce((n, r) => n + r.actualMicros, 0);
  assert.equal((await w.repos.books.getById(w.book.id)).budget.spentMicros, total);
});

test("a transient failure mid-way retries and does not pay again for finished images", async () => {
  const w = await world();
  let n = 0;
  const real = w.adapter.generateImage.bind(w.adapter);
  w.adapter.generateImage = async (a) => {
    if (++n === 4) throw Object.assign(new Error("slow down"), { code: "QUOTA", retryable: true });
    return real(a);
  };
  assert.equal((await w.run()).state, "SUCCEEDED");
  assert.equal(n, 7 + 1, "7 images plus exactly one failed attempt, nothing repeated");
  assert.equal((await w.repos.assets.listByBook(w.ws.id, w.book.id)).length, 7);
});

test("one page refused for safety does not lose the others; the job reports which page failed", async () => {
  const w = await world();
  let n = 0;
  const real = w.adapter.generateImage.bind(w.adapter);
  w.adapter.generateImage = async (a) => {
    if (++n === 3) throw Object.assign(new Error("blocked"), { code: "SAFETY", retryable: false });
    return real(a);
  };
  const job = await w.run();
  assert.equal(job.state, "FAILED");
  assert.equal(job.error.stage, "ASSETS");
  assert.match(job.error.message, /pages: p\d+/);
  assert.equal((await w.repos.assets.listByBook(w.ws.id, w.book.id)).length, 6, "the other six images are kept");
  assert.equal((await w.repos.books.getById(w.book.id)).status, "DRAFT");
});

test("a retry after a partial failure only draws what is missing", async () => {
  const w = await world();
  let n = 0;
  const real = w.adapter.generateImage.bind(w.adapter);
  w.adapter.generateImage = async (a) => {
    if (++n === 3) throw Object.assign(new Error("blocked"), { code: "SAFETY", retryable: false });
    return real(a);
  };
  assert.equal((await w.run()).state, "FAILED");
  const before = n;
  // Retry the way the API does: reset the unfinished steps and run again.
  for (const step of await w.repos.steps.listByJob(w.job.id)) if (step.state !== "SUCCEEDED") await w.repos.steps.update(step.id, { state: "QUEUED", attempts: 0, error: null });
  await w.repos.jobs.update(w.job.id, { state: "QUEUED", error: null, retryCount: 1 });
  await w.orch.start(w.job.id);
  await w.drain();
  assert.equal(before, 7);
  assert.equal(n, 8, "only the one missing page was drawn again");
  assert.equal((await w.repos.jobs.getById(w.job.id)).state, "SUCCEEDED");
  assert.equal((await w.repos.assets.listByBook(w.ws.id, w.book.id)).length, 7);
});

test("the budget is checked before every image and the step stops when it is gone", async () => {
  // Room for text and a couple of images only.
  const w = await world({ limitUsd: 0.12 });
  const job = await w.run();
  assert.equal(job.state, "FAILED");
  assert.equal(job.error.code, "BUDGET_EXCEEDED");
  const images = w.adapter.calls.filter((c) => c.kind === "image").length;
  assert.ok(images >= 1 && images < 7, `stopped early (${images} images)`);
  const book = await w.repos.books.getById(w.book.id);
  assert.ok(book.budget.spentMicros < usdToMicros(0.12) + 40_000 + 100_000, "overshoot is at most one call");
});

test("cancelling during images keeps what was drawn and stops", async () => {
  const w = await world();
  let n = 0;
  const real = w.adapter.generateImage.bind(w.adapter);
  w.adapter.generateImage = async (a) => {
    if (++n === 3) await w.repos.jobs.update(w.job.id, { cancelRequested: true });
    return real(a);
  };
  const job = await w.run();
  assert.equal(job.state, "CANCELLED");
  const count = (await w.repos.assets.listByBook(w.ws.id, w.book.id)).length;
  assert.ok(count >= 3 && count < 7);
});

test("assets refuse to run without an art bible, before any paid call", async () => {
  const w = await world({ stages: ["ASSETS"] });
  const job = await w.run();
  assert.equal(job.state, "FAILED");
  assert.equal(job.error.code, "NOT_READY");
  assert.equal(w.adapter.calls.length, 0);
});

test("demo mode draws placeholders and costs nothing", async () => {
  const w = await world({ rates: { textUsdPerMillionTokens: 0, imageUsdPerImage: 0 } });
  assert.equal((await w.run()).state, "SUCCEEDED");
  assert.equal((await w.repos.books.getById(w.book.id)).budget.spentMicros, 0);
});

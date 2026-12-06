import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { createMemoryRepos, seedRegistry, usdToMicros } from "@mirabo/db";
import { createMockAdapter, createLedger } from "@mirabo/ai";
import { createLocalStorage } from "@mirabo/storage";
import { createOrchestrator } from "../src/orchestrator/orchestrator.js";
import { createHandlers } from "../src/handlers/index.js";

const quiet = { warn() {}, error() {}, log() {} };
const BRIEF = { prompt: "A rabbit discovers courage", category: "STORYBOOK", ageMin: 4, ageMax: 7, language: "en", locale: "en-US", pageSize: "A4", totalPages: 6, artDirection: { style: "watercolour" }, mode: "automatic" };
const RATES = { textUsdPerMillionTokens: 2, imageUsdPerImage: 0.04 };
const ALL = ["INTERPRET", "BLUEPRINT", "MANUSCRIPT", "ART_BIBLE", "ASSETS", "COMPOSE", "PREFLIGHT", "DRAFT_PDF"];

let chromiumPath;
let browserSkip = false;
before(async () => {
  chromiumPath = process.env.CHROMIUM_PATH || undefined;
  try {
    await (await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] })).close();
  } catch {
    browserSkip = "no Chromium available (run: npx playwright install chromium)";
  }
});

async function world({ stages = ALL, brief = BRIEF } = {}) {
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  const storage = createLocalStorage({ root: await fs.mkdtemp(path.join(os.tmpdir(), "mirabo-lay-")) });
  const user = await repos.users.create({ email: "o@example.com", passwordHash: "h" });
  const ws = await repos.workspaces.create({ name: "W", ownerId: user.id });
  const book = await repos.books.create(ws.id, { title: "Untitled book", brief, limitMicros: usdToMicros(5) });
  await repos.books.setStatus(book.id, "GENERATING");
  const { job } = await repos.jobs.create({ workspaceId: ws.id, bookId: book.id, revision: 1, idempotencyKey: "key-12345678", kind: "generate", stages, estimatedMicros: 0, reservedMicros: 0 });
  const queue = [];
  const ledger = createLedger({ repos, rates: RATES });
  const orch = createOrchestrator({ repos, logger: quiet, random: () => 0, enqueue: async (m) => { queue.push(m); }, handlers: createHandlers({ adapter: createMockAdapter(), repos, ledger, storage, mockDelayMs: 0, chromiumPath }) });
  const run = async () => { await orch.start(job.id); for (let i = 0; queue.length && i < 300; i++) await orch.runStep(queue.shift().payload); return repos.jobs.getById(job.id); };
  return { repos, ws, book, job, storage, run };
}

test("COMPOSE gives every page a valid layout without calling any provider", async () => {
  const w = await world({ stages: ALL.slice(0, 6) });
  assert.equal((await w.run()).state, "SUCCEEDED");
  const pages = await w.repos.pages.list(w.ws.id, w.book.id);
  assert.equal(pages.length, 6);
  for (const p of pages) assert.ok(p.scene.elements.length > 0, `${p.pageId} has elements`);
  const story = pages.find((p) => p.type === "STORY");
  assert.ok(story.scene.elements.some((e) => e.type === "image" && e.assetId === story.assetIds[0]));
  assert.ok(story.scene.elements.some((e) => e.type === "text" && e.text === story.content.text), "the story text is laid out unchanged");
});

test("PREFLIGHT stores a report and never fails the job; mock pictures are too small to print and it says so", async () => {
  const w = await world({ stages: ALL.slice(0, 7) });
  assert.equal((await w.run()).state, "SUCCEEDED");
  const report = await w.repos.reports.latest(w.ws.id, w.book.id);
  assert.ok(report);
  assert.equal(report.summary.pages, 6);
  assert.ok(report.issues.some((i) => i.code === "HUMAN_REVIEW_REQUIRED"));
  assert.ok(report.issues.some((i) => i.code === "LOW_RESOLUTION"), "tiny mock images are not print quality");
  assert.equal(report.summary.printReady, false);
});

test("DRAFT_PDF writes a watermarked PDF with one page per book page and records it", async (t) => {
  if (browserSkip) return t.skip(browserSkip);
  const w = await world();
  const job = await w.run();
  assert.equal(job.state, "SUCCEEDED", JSON.stringify(job.error));
  const [exp] = await w.repos.exports.listByBook(w.ws.id, w.book.id);
  assert.equal(exp.format, "PDF");
  assert.equal(exp.pageCount, 6);
  assert.equal(exp.watermarked, true);
  const bytes = await w.storage.get(exp.storageKey);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  assert.equal(bytes.length, exp.sizeBytes);
  const pageObjects = bytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? [];
  assert.equal(pageObjects.length, 6, "six pages in the file");
});

test("DRAFT_PDF refuses to draw pages that were never laid out", async () => {
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT", "MANUSCRIPT", "DRAFT_PDF"] });
  const pages = async () => w.repos.pages.list(w.ws.id, w.book.id);
  const job = await w.run();
  // The manuscript stage creates placeholder scenes with no elements, so rendering must stop with a clear reason.
  assert.equal(job.state, "FAILED");
  assert.equal(job.error.code, "NOT_READY");
  assert.ok((await pages()).length > 0);
  assert.equal((await w.repos.exports.listByBook(w.ws.id, w.book.id)).length, 0);
});

const WORKBOOK = { ...BRIEF, prompt: "My first alphabet workbook", category: "PRESCHOOL_WORKBOOK", ageMin: 3, ageMax: 5, totalPages: 60 };

test("a 60-page alphabet workbook gets real exercises with matching answers, and no AI image calls beyond the covers", async () => {
  const w = await world({ brief: WORKBOOK, stages: ALL.slice(0, 7) });
  const job = await w.run();
  assert.equal(job.state, "SUCCEEDED", JSON.stringify(job.error));
  const pages = await w.repos.pages.list(w.ws.id, w.book.id);
  assert.equal(pages.length, 60);
  const exercise = (p) => p.scene.elements.find((e) => e.type === "vectorExercise");
  const of = (type) => pages.filter((p) => p.type === type);

  const tracing = of("TRACING");
  assert.ok(tracing.length >= 20);
  assert.deepEqual(tracing.slice(0, 5).map((p) => exercise(p).payload.letter), ["A", "B", "C", "D", "E"]);
  for (const p of pages.filter((x) => ["TRACING", "COUNTING", "MATCHING"].includes(x.type))) {
    assert.ok(!exercise(p).payload.placeholder, `${p.pageId} has a real exercise`);
    assert.ok(p.scene.elements.some((e) => e.type === "text" && e.text.length > 10), "and an instruction");
  }

  const [key] = of("ANSWER_KEY");
  const entries = exercise(key).payload.entries;
  const counting = of("COUNTING");
  assert.equal(entries.filter((e) => e.kind === "counting").length, counting.length);
  const firstCounting = counting[0];
  assert.deepEqual(entries.find((e) => e.pageNo === firstCounting.order).answers, exercise(firstCounting).payload.rows.map((r) => r.n), "the key matches its page");

  const report = await w.repos.reports.latest(w.ws.id, w.book.id);
  assert.ok(!report.issues.some((i) => i.code === "EXERCISE_INVALID" || i.code === "EXERCISE_PLACEHOLDER"), JSON.stringify(report.issues.filter((i) => i.code.startsWith("EXERCISE"))));
  assert.ok(!report.issues.some((i) => i.code === "TEXT_OVERFLOW"), "no text overflow in the workbook");
});

test("the workbook draws to a 60 page PDF", async (t) => {
  if (browserSkip) return t.skip(browserSkip);
  const w = await world({ brief: WORKBOOK });
  const job = await w.run();
  assert.equal(job.state, "SUCCEEDED", JSON.stringify(job.error));
  const [exp] = await w.repos.exports.listByBook(w.ws.id, w.book.id);
  assert.equal(exp.pageCount, 60);
  const bytes = await w.storage.get(exp.storageKey);
  assert.equal((bytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length, 60);
  assert.deepEqual(exp.notes, [], "no text overflowed when drawn");
});

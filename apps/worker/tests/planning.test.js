import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryRepos, seedRegistry, usdToMicros } from "@mirabo/db";
import { createMockAdapter, createLedger } from "@mirabo/ai";
import { createOrchestrator } from "../src/orchestrator/orchestrator.js";
import { createHandlers } from "../src/handlers/index.js";

const quiet = { warn() {}, error() {}, log() {} };
const BRIEF = { prompt: "A rabbit discovers courage", category: "STORYBOOK", ageMin: 4, ageMax: 7, language: "en", locale: "en-US", pageSize: "A4", totalPages: 20, artDirection: { style: "watercolour" }, mode: "automatic" };

async function world({ stages, kind = "generate", brief = BRIEF, rates = { textUsdPerMillionTokens: 2, imageUsdPerImage: 0.04 }, limitUsd = 5, adapter = createMockAdapter(), outline } = {}) {
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  const user = await repos.users.create({ email: "o@example.com", passwordHash: "h" });
  const ws = await repos.workspaces.create({ name: "W", ownerId: user.id });
  let book = await repos.books.create(ws.id, { title: "Untitled book", brief, limitMicros: usdToMicros(limitUsd) });
  if (outline) book = await repos.books.update(ws.id, book.id, { outline });
  await repos.books.setStatus(book.id, "GENERATING");
  const { job } = await repos.jobs.create({ workspaceId: ws.id, bookId: book.id, revision: 1, idempotencyKey: "key-12345678", kind, stages, estimatedMicros: 0, reservedMicros: 0 });
  const queue = [];
  const ledger = createLedger({ repos, rates });
  const orch = createOrchestrator({ repos, logger: quiet, random: () => 0, enqueue: async (m) => { queue.push(m); }, handlers: createHandlers({ adapter, repos, ledger, mockDelayMs: 0 }) });
  const drain = async () => { for (let i = 0; queue.length && i < 200; i++) await orch.runStep(queue.shift().payload); };
  return { repos, ws, book, job, orch, drain, adapter };
}

test("an outline job plans the pages, saves them unapproved and leaves the book a draft", async () => {
  const w = await world({ kind: "outline", stages: ["INTERPRET", "BLUEPRINT"] });
  await w.orch.start(w.job.id);
  await w.drain();
  const book = await w.repos.books.getById(w.book.id);
  assert.equal((await w.repos.jobs.getById(w.job.id)).state, "SUCCEEDED");
  assert.equal(book.status, "DRAFT");
  assert.equal(book.outline.blueprint.pages.length, 20);
  assert.equal(book.outline.approvedAt, null);
  assert.equal((await w.repos.pages.list(w.ws.id, book.id)).length, 0, "no pages are written until the manuscript stage");
});

test("a full run writes real page text and every page validates", async () => {
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT", "MANUSCRIPT"] });
  await w.orch.start(w.job.id);
  await w.drain();
  const pages = await w.repos.pages.list(w.ws.id, w.book.id);
  assert.equal(pages.length, 20);
  assert.deepEqual(pages.map((p) => p.order), pages.map((_, i) => i + 1));
  assert.equal(pages[0].type, "FRONT_COVER");
  assert.ok(pages[0].content.title.length > 0);
  assert.ok(pages[5].content.text.length > 0, "story pages carry actual text");
  assert.ok(pages[5].content.artBrief.length > 0);
  assert.equal(pages[5].scene.widthMm, 210);
  assert.equal(pages[0].id.length > 0, true);
});

test("the manuscript is written in batches of eight pages", async () => {
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT", "MANUSCRIPT"] });
  await w.orch.start(w.job.id);
  await w.drain();
  assert.equal(w.adapter.calls.filter((c) => c.task === "manuscript").length, 3, "20 pages = 8 + 8 + 4");
});

test("every call is recorded with its cost, and the book's spent total matches", async () => {
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT", "MANUSCRIPT"] });
  await w.orch.start(w.job.id);
  await w.drain();
  const rows = await w.repos.usage.listByBook(w.ws.id, w.book.id);
  assert.equal(rows.length, 5, "recommend, blueprint and three manuscript batches");
  assert.deepEqual([...new Set(rows.map((r) => r.stage))].sort(), ["BLUEPRINT", "INTERPRET", "MANUSCRIPT"]);
  assert.ok(rows.every((r) => r.promptVersion && r.model && r.inputHash.length === 64));
  const total = rows.reduce((n, r) => n + r.actualMicros, 0);
  const book = await w.repos.books.getById(w.book.id);
  assert.equal(book.budget.spentMicros, total);
  assert.ok(total > 0);
});

test("a category chosen as AUTO is filled in from the recommendation, a chosen one is kept", async () => {
  const auto = await world({ brief: { ...BRIEF, category: "AUTO", totalPages: 4 }, stages: ["INTERPRET", "BLUEPRINT"], kind: "outline" });
  await auto.orch.start(auto.job.id);
  await auto.drain();
  assert.ok((await auto.repos.books.getById(auto.book.id)).categoryKey, "category was filled in");

  const chosen = await world({ brief: { ...BRIEF, category: "STORYBOOK", totalPages: 4 }, stages: ["INTERPRET"], kind: "outline" });
  await chosen.repos.books.update(chosen.ws.id, chosen.book.id, { categoryKey: "STORYBOOK" });
  await chosen.orch.start(chosen.job.id);
  await chosen.drain();
  assert.equal((await chosen.repos.books.getById(chosen.book.id)).categoryKey, "STORYBOOK");
});

test("the manuscript refuses to run without an outline", async () => {
  const w = await world({ stages: ["MANUSCRIPT"] });
  await w.orch.start(w.job.id);
  await w.drain();
  const job = await w.repos.jobs.getById(w.job.id);
  assert.equal(job.state, "FAILED");
  assert.equal(job.error.code, "NOT_READY");
  assert.equal(w.adapter.calls.length, 0, "no paid call was made");
});

test("a retry after a failed batch does not pay again for batches already written", async () => {
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT", "MANUSCRIPT"] });
  let manuscriptCalls = 0;
  const real = w.adapter.generateStructured.bind(w.adapter);
  w.adapter.generateStructured = async (a) => {
    if (a.task === "manuscript" && ++manuscriptCalls === 2) throw Object.assign(new Error("slow down"), { code: "QUOTA", retryable: true });
    return real(a);
  };
  await w.orch.start(w.job.id);
  await w.drain();
  assert.equal((await w.repos.jobs.getById(w.job.id)).state, "SUCCEEDED");
  assert.equal(manuscriptCalls, 4, "batch 1, failed batch 2, retried batch 2, batch 3: batch 1 was not repeated");
  assert.equal((await w.repos.pages.list(w.ws.id, w.book.id)).length, 20);
});

test("when the budget runs out the job fails with BUDGET_EXCEEDED and the book returns to draft", async () => {
  // Tiny limit and a price high enough that the first call uses it up.
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT", "MANUSCRIPT"], limitUsd: 0.00001, rates: { textUsdPerMillionTokens: 1_000_000, imageUsdPerImage: 0 } });
  await w.orch.start(w.job.id);
  await w.drain();
  const job = await w.repos.jobs.getById(w.job.id);
  assert.equal(job.state, "FAILED");
  assert.equal(job.error.code, "BUDGET_EXCEEDED");
  assert.equal((await w.repos.books.getById(w.book.id)).status, "DRAFT");
  assert.ok(w.adapter.calls.length <= 2, "it stopped instead of continuing to spend");
});

test("a provider safety refusal fails the job once, without retries", async () => {
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT"], kind: "outline" });
  w.adapter.failNext({ code: "SAFETY", retryable: false });
  await w.orch.start(w.job.id);
  await w.drain();
  assert.equal(w.adapter.calls.length, 1);
  assert.equal((await w.repos.jobs.getById(w.job.id)).state, "FAILED");
});

test("demo mode costs nothing", async () => {
  const w = await world({ stages: ["INTERPRET", "BLUEPRINT", "MANUSCRIPT"], rates: { textUsdPerMillionTokens: 0, imageUsdPerImage: 0 } });
  await w.orch.start(w.job.id);
  await w.drain();
  assert.equal((await w.repos.books.getById(w.book.id)).budget.spentMicros, 0);
  assert.equal((await w.repos.usage.listByBook(w.ws.id, w.book.id)).length, 5, "still recorded, at zero cost");
});

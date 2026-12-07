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
const BRIEF = { prompt: "Farm animals to colour", category: "COLORING_CHILD", ageMin: 3, ageMax: 6, language: "en", locale: "en-US", pageSize: "A4", totalPages: 12, settings: { illustrationCount: 4, singleSided: true }, artDirection: { style: "clean outline" }, mode: "automatic" };
const RATES = { textUsdPerMillionTokens: 2, imageUsdPerImage: 0.04 };
const STAGES = ["INTERPRET", "BLUEPRINT", "MANUSCRIPT", "ART_BIBLE", "ASSETS", "COMPOSE", "PREFLIGHT"];

async function world() {
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  const storage = createLocalStorage({ root: await fs.mkdtemp(path.join(os.tmpdir(), "mirabo-col-")) });
  const user = await repos.users.create({ email: "o@example.com", passwordHash: "h" });
  const ws = await repos.workspaces.create({ name: "W", ownerId: user.id });
  const book = await repos.books.create(ws.id, { title: "Untitled book", brief: BRIEF, categoryKey: "COLORING_CHILD", limitMicros: usdToMicros(5) });
  await repos.books.setStatus(book.id, "GENERATING");
  const { job } = await repos.jobs.create({ workspaceId: ws.id, bookId: book.id, revision: 1, idempotencyKey: "key-12345678", kind: "generate", stages: STAGES, estimatedMicros: 0, reservedMicros: 0 });
  const queue = [];
  const ledger = createLedger({ repos, rates: RATES });
  const orch = createOrchestrator({ repos, logger: quiet, random: () => 0, enqueue: async (m) => { queue.push(m); }, handlers: createHandlers({ adapter: createMockAdapter(), repos, ledger, storage, mockDelayMs: 0 }) });
  const run = async () => { await orch.start(job.id); for (let i = 0; queue.length && i < 300; i++) await orch.runStep(queue.shift().payload); return repos.jobs.getById(job.id); };
  return { repos, ws, book, storage, run };
}

test("a coloring book is planned by code: every picture has a blank page behind it, and only pictures and covers are drawn", async () => {
  const w = await world();
  const job = await w.run();
  assert.equal(job.state, "SUCCEEDED", JSON.stringify(job.error));
  const pages = await w.repos.pages.list(w.ws.id, w.book.id);
  assert.deepEqual(pages.map((p) => p.type), ["FRONT_COVER", "COPYRIGHT", "COLORING", "BLANK", "COLORING", "BLANK", "COLORING", "BLANK", "COLORING", "BLANK", "BLANK", "BACK_COVER"]);
  for (const p of pages.filter((p) => p.type === "COLORING" || p.type === "BLANK")) assert.equal(p.content.text ?? "", "", "no words on coloring or blank pages");
  const drawn = (await w.repos.assets.listByBook(w.ws.id, w.book.id)).filter((a) => a.kind === "PAGE_ART");
  assert.equal(drawn.length, 6, "4 pictures and 2 covers; no character sheets, nothing for blank pages");
  assert.equal((await w.repos.assets.listByBook(w.ws.id, w.book.id)).some((a) => a.kind === "CHARACTER_SHEET"), false);
});

test("coloring pictures are cleaned to black lines on white, measured, laid out uncropped on a white page", async () => {
  const w = await world();
  await w.run();
  const pages = await w.repos.pages.list(w.ws.id, w.book.id);
  const page = pages.find((p) => p.type === "COLORING");
  const asset = await w.repos.assets.get(w.ws.id, page.assetIds[0]);
  assert.ok(asset.metadata.lineArt.darkRatio > 0.005 && asset.metadata.lineArt.greyRatio < 0.12, JSON.stringify(asset.metadata.lineArt));
  const { data } = await sharp(await w.storage.get(asset.storageKey)).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.ok(Math.max(...data.slice(0, 2000)) === 255, "paper is pure white");
  assert.equal(page.scene.background.toUpperCase(), "#FFFFFF");
  assert.equal(page.scene.elements.find((e) => e.type === "image").fit, "contain");
  const blank = pages.find((p) => p.type === "BLANK");
  assert.equal(blank.scene.background.toUpperCase(), "#FFFFFF");
  const report = await w.repos.reports.latest(w.ws.id, w.book.id);
  assert.equal(report.issues.some((i) => i.code === "PICTURE_SHADED" || i.code === "PICTURE_EMPTY" || i.code === "DUPLICATE_PICTURE"), false, JSON.stringify(report.issues.map((i) => i.code)));
});
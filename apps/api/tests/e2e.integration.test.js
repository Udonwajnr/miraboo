import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { chromium } from "playwright-core";
import { loadEnv } from "@mirabo/contracts";
import { createMemoryRepos, ensureOwner, seedRegistry } from "@mirabo/db";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createMockAdapter, createLedger, ratesFromEnv } from "@mirabo/ai";
import { createLocalStorage } from "@mirabo/storage";
import { createQueueClient } from "@mirabo/queue";
import { createOrchestrator } from "../../worker/src/orchestrator/orchestrator.js";
import { createHandlers } from "../../worker/src/handlers/index.js";
import { startWorkers } from "../../worker/src/queues/workers.js";
import { createApp } from "../src/app.js";

// Opt-in: needs a real Redis. API, queue and worker run in this process; the database is in memory.
const url = process.env.REDIS_URL_TEST;

// The pipeline ends with a PDF, so this test also needs a browser. Install one with: npx playwright install chromium
async function browserProblem() {
  try {
    await (await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] })).close();
    return null;
  } catch {
    return "no Chromium available (run: npx playwright install chromium)";
  }
}
const noBrowser = url ? await browserProblem() : null;

test("API to queue to worker: guided outline, approval, then a written manuscript", { skip: (!url && "set REDIS_URL_TEST to run") || noBrowser || false }, async () => {
  const prefix = `mirabo-e2e-${Date.now()}`;
  const env = loadEnv({ NODE_ENV: "test", AI_MODE: "demo", SESSION_SECRET: "x".repeat(40), STUDIO_ORIGIN: "http://localhost:3000" });
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  await ensureOwner(repos, { email: "owner@example.com", password: "correct horse battery" });

  const storage = createLocalStorage({ root: await fs.mkdtemp(path.join(os.tmpdir(), "mirabo-e2e-")) });
  const adapter = createMockAdapter();
  const ledger = createLedger({ repos, rates: ratesFromEnv(env) });
  const queue = createQueueClient(url, { prefix });
  const orchestrator = createOrchestrator({ repos, logger: { warn() {}, error() {}, log() {} }, enqueue: (m) => queue.enqueue(m), handlers: createHandlers({ adapter, repos, ledger, storage, mockDelayMs: 0, chromiumPath: process.env.CHROMIUM_PATH || undefined }) });
  const workers = startWorkers({ redisUrl: url, orchestrator, prefix, logger: { error() {} } });
  const app = createApp({ env, repos, queue, ai: adapter, storage });
  try {
    assert.equal((await request(app).get("/ready")).status, 200);
    const login = await request(app).post("/api/v1/auth/login").send({ email: "owner@example.com", password: "correct horse battery" });
    const cookie = login.headers["set-cookie"].map((c) => c.split(";")[0]).join("; ");
    const csrf = login.body.data.csrfToken;
    const as = (m, p) => request(app)[m](p).set("Cookie", cookie).set("x-csrf-token", csrf);

    const wait = async (jobId) => {
      const deadline = Date.now() + 15_000;
      let state;
      while (Date.now() < deadline) {
        state = (await as("get", `/api/v1/jobs/${jobId}`)).body.data.state;
        if (["SUCCEEDED", "FAILED"].includes(state)) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      return state;
    };

    // Guided flow: plan, approve, then generate.
    const book = (await as("post", "/api/v1/books").send({ prompt: "Milo learns to be brave", totalPages: 12, budgetUsd: 5, category: "STORYBOOK", mode: "guided", artDirection: { style: "watercolour" } })).body.data;
    const blocked = await as("post", `/api/v1/books/${book.id}/generate`).send({ approveBudget: true });
    assert.equal(blocked.status, 409);

    const planJob = (await as("post", `/api/v1/books/${book.id}/outline`).send({ approveBudget: true })).body.data;
    assert.equal(await wait(planJob.id), "SUCCEEDED");
    const outline = (await as("get", `/api/v1/books/${book.id}/outline`)).body.data;
    assert.equal(outline.blueprint.pages.length, 12);
    assert.equal((await as("post", `/api/v1/books/${book.id}/outline/approve`).send({})).status, 200);

    const job = (await as("post", `/api/v1/books/${book.id}/generate`).send({ approveBudget: true })).body.data;
    assert.equal(await wait(job.id), "SUCCEEDED");
    assert.equal((await as("get", `/api/v1/books/${book.id}`)).body.data.status, "EDITING");
    const pages = (await as("get", `/api/v1/books/${book.id}/pages`)).body.data;
    assert.equal(pages.length, 12);
    assert.ok(pages[3].content.text.length > 0);
    assert.ok((await as("get", `/api/v1/books/${book.id}/usage`)).body.data.length >= 3);

    // Real pictures exist, are linked to pages, and can be downloaded through the API.
    const assets = (await as("get", `/api/v1/books/${book.id}/assets`)).body.data;
    assert.ok(assets.some((a) => a.kind === "CHARACTER_SHEET"));
    assert.ok(assets.filter((a) => a.kind === "PAGE_ART").length >= 3);
    assert.ok(pages.some((p) => p.content.heroAssetId));
    const file = await as("get", assets[0].fileUrl).buffer(true).parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    assert.equal(file.headers["content-type"], "image/png");
    assert.equal(file.body.subarray(1, 4).toString(), "PNG");

    // Layout, quality report and the draft PDF come back through the API.
    assert.ok(pages.every((p) => p.scene.elements.length > 0), "every page was laid out");
    const quality = (await as("get", `/api/v1/books/${book.id}/quality`)).body.data;
    assert.equal(quality.summary.pages, 12);
    assert.ok(quality.issues.some((i) => i.code === "HUMAN_REVIEW_REQUIRED"));
    const exports = (await as("get", `/api/v1/books/${book.id}/exports`)).body.data;
    assert.equal(exports.length, 1);
    assert.equal(exports[0].watermarked, true);
    const pdf = await as("get", exports[0].fileUrl).buffer(true).parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    assert.equal(pdf.headers["content-type"], "application/pdf");
    assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");
    assert.equal((await request(app).get(exports[0].fileUrl)).status, 401, "signed-out users cannot download it");
  } finally {
    await workers.close();
    await queue.close();
  }
});

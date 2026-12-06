import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import sharp from "sharp";
import { loadEnv } from "@mirabo/contracts";
import { createMemoryRepos, hashPassword, seedRegistry } from "@mirabo/db";
import { createMockAdapter } from "@mirabo/ai";
import { createApp } from "../src/app.js";

const env = loadEnv({ NODE_ENV: "test", AI_MODE: "demo", SESSION_SECRET: "x".repeat(40), STUDIO_ORIGIN: "http://localhost:3000", PORT: "4000" });
const BRIEF = { mode: "automatic", prompt: "A rabbit named Milo learns to be brave", totalPages: 3, budgetUsd: 5, artDirection: { style: "soft watercolour" } };

async function setup() {
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  for (const email of ["owner@example.com", "other@example.com"]) {
    const user = await repos.users.create({ email, passwordHash: await hashPassword("correct horse battery") });
    await repos.workspaces.create({ name: email, ownerId: user.id });
  }
  const enqueued = [];
  const queue = { enqueue: async (m) => { enqueued.push(m); }, ping: async () => ({ ok: true }) };
  const files = new Map();
  const storage = {
    healthCheck: async () => ({ ok: true }),
    get: async (key) => { if (!files.has(key)) throw new Error("missing"); return files.get(key); },
    put: async (key, bytes) => { files.set(key, bytes); },
  };
  const app = createApp({ env, repos, queue, storage, ai: createMockAdapter() });
  const session = async (email) => {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password: "correct horse battery" });
    const cookie = res.headers["set-cookie"].map((c) => c.split(";")[0]).join("; ");
    const csrf = res.body.data.csrfToken;
    const me = await request(app).get("/api/v1/me").set("Cookie", cookie);
    return {
      workspaceId: me.body.data.workspaceId,
      get: (p) => request(app).get(p).set("Cookie", cookie),
      post: (p) => request(app).post(p).set("Cookie", cookie).set("x-csrf-token", csrf),
      patch: (p) => request(app).patch(p).set("Cookie", cookie).set("x-csrf-token", csrf),
    };
  };
  return { app, repos, files, enqueued, session };
}

const png = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#88aa44" } }).png().toBuffer();

/** A book with three pages: a story page with a picture and linked text, a title page, a back cover. */
async function bookWithPages({ repos, session }) {
  const s = await session("owner@example.com");
  const created = await s.post("/api/v1/books").send(BRIEF);
  const bookId = created.body.data.id;
  const asset = await repos.assets.create({ workspaceId: s.workspaceId, bookId, storageKey: "k/a.png", kind: "PAGE_ART", hash: "h-a", size: 10, mimeType: "image/png", width: 2400, height: 3200, provider: "mock", model: "m", metadata: {} });
  const base = (id) => ({ id, x: 10, y: 10, w: 100, h: 30, rotation: 0, zIndex: 1, opacity: 1, locked: false });
  const story = {
    widthMm: 210, heightMm: 297, background: "#FFF9E8",
    elements: [
      { ...base("p02-art"), type: "image", assetId: asset.id, fit: "cover", x: 0, y: 0, w: 210, h: 297, zIndex: 0 },
      { ...base("p02-text"), type: "text", text: "Milo took a small step.", contentKey: "content.text", override: false, fontFamily: "Lora", fontSizePt: 18, align: "left", lineHeight: 1.3, color: "#1E2B26", y: 200, w: 180, h: 60 },
    ],
  };
  const plain = { widthMm: 210, heightMm: 297, background: "#FFF9E8", elements: [{ ...base("p01-t"), type: "text", text: "Title", contentKey: "content.title", override: false, fontFamily: "Fredoka", fontSizePt: 28, align: "center", lineHeight: 1.2, color: "#1E2B26" }] };
  await repos.pages.replaceAll(s.workspaceId, bookId, [
    { id: "p01", order: 1, type: "TITLE", content: { title: "Title" }, scene: plain },
    { id: "p02", order: 2, type: "STORY", content: { text: "Milo took a small step." }, scene: story },
    { id: "p03", order: 3, type: "BACK_COVER", content: {}, scene: plain },
  ]);
  await repos.pages.update(s.workspaceId, bookId, "p02", { assetIds: [asset.id], content: { text: "Milo took a small step.", heroAssetId: asset.id } });
  await repos.books.setStatus(bookId, "EDITING");
  return { s, bookId, asset, story };
}


test("saving a moved and edited page keeps the words in step and refreshes the quality report", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const scene = structuredClone(story);
  scene.elements[1].text = "Milo took one brave step.";
  scene.elements[1].x = 25;
  const res = await s.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.page.scene.elements[1].x, 25);
  assert.equal(res.body.data.page.content.text, "Milo took one brave step.", "the linked text is updated too");
  assert.equal(typeof res.body.data.quality.critical, "number");
  const report = await s.get(`/api/v1/books/${bookId}/quality`);
  assert.equal(report.status, 200);
});

test("an override text box does not change the page's own words", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const scene = structuredClone(story);
  scene.elements[1].text = "A caption only";
  scene.elements[1].override = true;
  const res = await s.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.page.content.text, "Milo took a small step.");
});

test("a bad page is refused: broken scene, changed size, a picture from somewhere else, unknown page", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const url = `/api/v1/books/${bookId}/pages/p02`;
  assert.equal((await s.patch(url).send({ scene: { widthMm: 210 } })).status, 422);
  const bigger = { ...structuredClone(story), widthMm: 300 };
  const size = await s.patch(url).send({ scene: bigger });
  assert.equal(size.status, 422);
  assert.match(size.body.error.message, /size/i);
  const foreign = structuredClone(story);
  foreign.elements[0].assetId = "not-in-this-book";
  assert.equal((await s.patch(url).send({ scene: foreign })).status, 422);
  assert.equal((await s.patch(`/api/v1/books/${bookId}/pages/zzz`).send({ scene: story })).status, 404);
});

test("pages cannot be edited while the book is generating, or by another workspace", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const other = await ctx.session("other@example.com");
  assert.equal((await other.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene: story })).status, 404);
  await ctx.repos.books.setStatus(bookId, "GENERATING");
  const res = await s.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene: story });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, "BOOK_LOCKED");
});

test("resetting a page's layout puts the template back and keeps the words", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const scene = structuredClone(story);
  scene.elements[1].x = 77;
  scene.elements[1].fontSizePt = 40;
  await s.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene });
  const res = await s.post(`/api/v1/books/${bookId}/pages/p02/relayout`).send({});
  assert.equal(res.status, 200);
  const text = res.body.data.page.scene.elements.find((e) => e.type === "text" && e.text.includes("Milo"));
  assert.ok(text, "the page's own words are on the page again");
  assert.notEqual(text.fontSizePt, 40);
  assert.ok(res.body.data.page.scene.elements.some((e) => e.type === "image"), "the picture is still placed");
});

test("uploading a picture stores it once, checks it is a real image and not tiny", async () => {
  const ctx = await setup();
  const { s, bookId } = await bookWithPages(ctx);
  const url = `/api/v1/books/${bookId}/assets/upload`;
  const bytes = await png(900, 1200);
  const first = await s.post(url).set("Content-Type", "image/png").send(bytes);
  assert.equal(first.status, 201);
  assert.equal(first.body.data.width, 900);
  assert.ok(!JSON.stringify(first.body).includes("storageKey"));
  const again = await s.post(url).set("Content-Type", "image/png").send(bytes);
  assert.equal(again.body.data.id, first.body.data.id, "the same picture is not stored twice");
  assert.equal((await s.post(url).set("Content-Type", "image/png").send(await png(100, 100))).status, 422);
  assert.equal((await s.post(url).set("Content-Type", "image/png").send(Buffer.from("not a picture at all"))).status, 422);
  assert.equal((await s.post(url).set("Content-Type", "text/plain").send("hello")).status, 422);
});

test("an uploaded picture can be put on a page and the page records it", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const up = await s.post(`/api/v1/books/${bookId}/assets/upload`).set("Content-Type", "image/png").send(await png(900, 1200));
  const scene = structuredClone(story);
  scene.elements[0].assetId = up.body.data.id;
  const res = await s.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene });
  assert.equal(res.status, 200);
  assert.deepEqual((await ctx.repos.pages.list(s.workspaceId, bookId)).find((p) => p.pageId === "p02").assetIds, [up.body.data.id]);
});

test("drawing a picture again needs approval and a picture plan, and keeps the page layout", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const url = `/api/v1/books/${bookId}/pages/p02/redraw`;
  assert.equal((await s.post(url).send({})).status, 422, "no approval");
  const noPlan = await s.post(url).send({ approveBudget: true });
  assert.equal(noPlan.status, 409);
  assert.equal(noPlan.body.error.code, "NOT_READY");

  const book = await ctx.repos.books.getById(bookId);
  const artBible = { style: "soft watercolour", palette: [{ name: "moss", hex: "#88aa44" }], rules: ["no text"], characters: [], scenes: [{ pageId: "p02", prompt: "Milo takes a step", characterIds: [], safeTextArea: "bottom", aspectRatio: "3:4" }] };
  await ctx.repos.books.update(s.workspaceId, bookId, { outline: { ...(book.outline ?? {}), artBible } });

  // Move the text first: redrawing must not undo the founder's layout.
  const scene = structuredClone(story);
  scene.elements[1].x = 33;
  await s.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene });

  const res = await s.post(url).send({ approveBudget: true });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.notEqual(res.body.data.asset.id, story.elements[0].assetId);
  const image = res.body.data.page.scene.elements.find((e) => e.type === "image");
  assert.equal(image.assetId, res.body.data.asset.id, "the new picture is on the page");
  assert.equal(res.body.data.page.scene.elements.find((e) => e.type === "text").x, 33, "the layout was kept");
  assert.ok((await s.get(`/api/v1/books/${bookId}/usage`)).body.data.length >= 1, "the call is in the cost ledger");
});

test("approving needs the must-fix findings acknowledged, and any later edit takes approval back", async () => {
  const ctx = await setup();
  const { s, bookId, story } = await bookWithPages(ctx);
  const blocked = await s.post(`/api/v1/books/${bookId}/approve`).send({});
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, "ISSUES_NOT_ACKNOWLEDGED");
  assert.equal((await s.get(`/api/v1/books/${bookId}`)).body.data.status, "EDITING");

  const ok = await s.post(`/api/v1/books/${bookId}/approve`).send({ acknowledgeIssues: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.acknowledgedIssues, true);
  const book = (await s.get(`/api/v1/books/${bookId}`)).body.data;
  assert.equal(book.status, "APPROVED");
  assert.ok(book.approvedAt);

  const scene = structuredClone(story);
  scene.elements[1].x = 40;
  await s.patch(`/api/v1/books/${bookId}/pages/p02`).send({ scene });
  const after = (await s.get(`/api/v1/books/${bookId}`)).body.data;
  assert.equal(after.status, "EDITING");
  assert.equal(after.approvedAt, null);
});

test("rebuilding the PDF queues a free job, and refuses when there are no pages", async () => {
  const ctx = await setup();
  const empty = await ctx.session("owner@example.com");
  const made = await empty.post("/api/v1/books").send(BRIEF);
  assert.equal((await empty.post(`/api/v1/books/${made.body.data.id}/rebuild`).send({})).status, 409);

  const { s, bookId } = await bookWithPages(ctx);
  const res = await s.post(`/api/v1/books/${bookId}/rebuild`).send({});
  assert.equal(res.status, 202);
  assert.equal(res.body.data.kind, "rebuild");
  assert.equal(res.body.data.estimatedCostUsd, 0);
  assert.equal(ctx.enqueued.length, 1);
  const job = (await ctx.repos.jobs.getById(res.body.data.id));
  assert.deepEqual(job.stages, ["PREFLIGHT", "DRAFT_PDF"]);
});

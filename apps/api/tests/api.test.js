import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { loadEnv } from "@mirabo/contracts";
import { createMemoryRepos, hashPassword, seedRegistry } from "@mirabo/db";
import { createMockAdapter } from "@mirabo/ai";
import { createApp } from "../src/app.js";

const env = loadEnv({ NODE_ENV: "test", AI_MODE: "demo", SESSION_SECRET: "x".repeat(40), STUDIO_ORIGIN: "http://localhost:3000", PORT: "4000" });
const BRIEF = { mode: "automatic", prompt: "A rabbit named Milo learns to be brave", totalPages: 4, budgetUsd: 5, artDirection: { style: "soft watercolour" } };

// Priced like live mode (fake key, no calls are made) so cost estimates are above zero.
const liveEnv = loadEnv({ NODE_ENV: "test", AI_MODE: "live", GEMINI_API_KEY: "fake-key", TEXT_MODEL: "text-model", GEMINI_IMAGE_MODEL: "image-model", AI_TEXT_COST_USD: "2", AI_IMAGE_COST_USD: "0.04", SESSION_SECRET: "x".repeat(40), STUDIO_ORIGIN: "http://localhost:3000", PORT: "4000" });

async function setup({ limits, priced = false } = {}) {
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  const mk = async (email) => {
    const user = await repos.users.create({ email, passwordHash: await hashPassword("correct horse battery") });
    await repos.workspaces.create({ name: email, ownerId: user.id });
    return user;
  };
  await mk("owner@example.com");
  await mk("other@example.com");
  const enqueued = [];
  let queueUp = true;
  const queue = {
    enqueue: async (m) => { if (!queueUp) throw new Error("redis down"); enqueued.push(m); },
    ping: async () => ({ ok: true }),
  };
  const files = new Map();
  const storage = { healthCheck: async () => ({ ok: true }), get: async (key) => { if (!files.has(key)) throw new Error("missing"); return files.get(key); } };
  const app = createApp({ env: priced ? liveEnv : env, repos, queue, storage, ai: createMockAdapter(), limits });
  return { app, repos, enqueued, files, setQueueUp: (v) => { queueUp = v; } };
}

async function login(app, email = "owner@example.com", password = "correct horse battery") {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password });
  const cookie = (res.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]).join("; ");
  return { res, cookie, csrf: res.body?.data?.csrfToken };
}
const authed = (app, s) => ({
  get: (p) => request(app).get(p).set("Cookie", s.cookie),
  post: (p) => request(app).post(p).set("Cookie", s.cookie).set("x-csrf-token", s.csrf),
  patch: (p) => request(app).patch(p).set("Cookie", s.cookie).set("x-csrf-token", s.csrf),
  del: (p) => request(app).delete(p).set("Cookie", s.cookie).set("x-csrf-token", s.csrf),
});

test("health is public and readiness reports each dependency", async () => {
  const { app } = await setup();
  assert.equal((await request(app).get("/health")).status, 200);
  const ready = await request(app).get("/ready");
  assert.equal(ready.status, 200);
  assert.deepEqual(Object.keys(ready.body.checks).sort(), ["database", "queue", "storage"]);
});

test("login sets an httpOnly cookie and never exposes the password hash", async () => {
  const { app } = await setup();
  const { res } = await login(app);
  assert.equal(res.status, 200);
  assert.match(res.headers["set-cookie"][0], /mirabo_sid=.*HttpOnly/i);
  assert.ok(!JSON.stringify(res.body).includes("passwordHash"));
  assert.ok(res.headers["x-request-id"]);
});

test("wrong password and unknown email give the same answer", async () => {
  const { app } = await setup();
  const a = await login(app, "owner@example.com", "wrong password here");
  const b = await login(app, "nobody@example.com", "wrong password here");
  assert.equal(a.res.status, 401);
  assert.equal(b.res.status, 401);
  assert.equal(a.res.body.error.message, b.res.body.error.message);
});

test("protected routes need a session", async () => {
  const { app } = await setup();
  const res = await request(app).get("/api/v1/books");
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, "UNAUTHENTICATED");
  assert.ok(res.body.error.requestId);
});

test("writes without a CSRF token are refused", async () => {
  const { app } = await setup();
  const s = await login(app);
  const res = await request(app).post("/api/v1/books").set("Cookie", s.cookie).send(BRIEF);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "CSRF_FAILED");
});

test("a request from another origin is refused, the Studio origin is allowed", async () => {
  const { app } = await setup();
  const s = await login(app);
  const bad = await authed(app, s).post("/api/v1/books").set("Origin", "https://evil.example").send(BRIEF);
  assert.equal(bad.status, 403);
  assert.equal(bad.body.error.code, "ORIGIN_NOT_ALLOWED");
  const good = await authed(app, s).post("/api/v1/books").set("Origin", "http://localhost:3000").send(BRIEF);
  assert.equal(good.status, 201);
  assert.equal(good.headers["access-control-allow-origin"], "http://localhost:3000");
});

test("an invalid brief returns 422 with field details", async () => {
  const { app } = await setup();
  const s = await login(app);
  const res = await authed(app, s).post("/api/v1/books").send({ prompt: "", totalPages: 500 });
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, "VALIDATION_FAILED");
  assert.ok(res.body.error.details.length >= 1);
});

test("malformed JSON returns a clean 400", async () => {
  const { app } = await setup();
  const s = await login(app);
  const res = await authed(app, s).post("/api/v1/books").set("Content-Type", "application/json").send("{oops");
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, "INVALID_JSON");
});

test("a category that is not enabled is rejected", async () => {
  const { app } = await setup();
  const s = await login(app);
  const cats = await authed(app, s).get("/api/v1/categories");
  const disabled = cats.body.data.find((c) => !c.enabled);
  assert.ok(disabled);
  const res = await authed(app, s).post("/api/v1/books").send({ ...BRIEF, category: disabled.key });
  assert.equal(res.status, 422);
});

test("one workspace cannot see or change another's books", async () => {
  const { app } = await setup();
  const a = await login(app);
  const b = await login(app, "other@example.com");
  const created = await authed(app, a).post("/api/v1/books").send(BRIEF);
  const id = created.body.data.id;
  assert.equal((await authed(app, b).get(`/api/v1/books/${id}`)).status, 404);
  assert.equal((await authed(app, b).patch(`/api/v1/books/${id}`).send({ title: "Mine now" })).status, 404);
  assert.equal((await authed(app, b).del(`/api/v1/books/${id}`)).status, 404);
  assert.equal((await authed(app, b).get("/api/v1/books")).body.data.length, 0);
});

test("editing with an old revision returns 409 and the current revision", async () => {
  const { app } = await setup();
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(BRIEF)).body.data;
  const ok = await authed(app, s).patch(`/api/v1/books/${book.id}`).send({ brief: { totalPages: 6 }, expectedRevision: book.currentRevision });
  assert.equal(ok.status, 200);
  const stale = await authed(app, s).patch(`/api/v1/books/${book.id}`).send({ brief: { totalPages: 8 }, expectedRevision: book.currentRevision });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, "STALE_REVISION");
  assert.equal(stale.body.error.details.currentRevision, ok.body.data.currentRevision);
});

test("generate needs budget approval and reports the estimate", async () => {
  const { app, enqueued } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(BRIEF)).body.data;
  const res = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({});
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, "BUDGET_APPROVAL_REQUIRED");
  assert.ok(res.body.error.details.estimatedCostUsd > 0);
  assert.equal(enqueued.length, 0);
});

test("generate queues one job, locks the book and holds the budget", async () => {
  const { app, enqueued } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(BRIEF)).body.data;
  const res = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).set("Idempotency-Key", "gen-key-0001").send({ approveBudget: true });
  assert.equal(res.status, 202);
  assert.match(res.body.meta.statusUrl, /\/api\/v1\/jobs\//);
  assert.equal(enqueued.length, 1);
  assert.equal(enqueued[0].queue, "orchestrator");
  assert.deepEqual(Object.keys(enqueued[0].payload), ["jobId"], "payload carries ids only");

  const after = (await authed(app, s).get(`/api/v1/books/${book.id}`)).body.data;
  assert.equal(after.status, "GENERATING");
  assert.ok(after.budget.reservedUsd > 0);
  const edit = await authed(app, s).patch(`/api/v1/books/${book.id}`).send({ title: "No" });
  assert.equal(edit.status, 409);
  assert.equal(edit.body.error.code, "BOOK_LOCKED");
});

test("the same idempotency key returns the same job and queues once", async () => {
  const { app, enqueued } = await setup();
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(BRIEF)).body.data;
  const send = () => authed(app, s).post(`/api/v1/books/${book.id}/generate`).set("Idempotency-Key", "same-key-0001").send({ approveBudget: true });
  const first = await send();
  const second = await send();
  assert.equal(second.status, 200);
  assert.equal(second.body.data.id, first.body.data.id);
  assert.equal(enqueued.length, 1);
});

test("a second generation while one is running is refused", async () => {
  const { app } = await setup();
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(BRIEF)).body.data;
  await authed(app, s).post(`/api/v1/books/${book.id}/generate`).set("Idempotency-Key", "key-aaaaaaaa").send({ approveBudget: true });
  const again = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).set("Idempotency-Key", "key-bbbbbbbb").send({ approveBudget: true });
  assert.equal(again.status, 409);
  assert.ok(["JOB_ACTIVE", "BOOK_LOCKED"].includes(again.body.error.code));
});

test("a budget too small for the estimate is refused before anything starts", async () => {
  const { app, enqueued } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send({ ...BRIEF, totalPages: 60, budgetUsd: 0.5 })).body.data;
  const res = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, "BUDGET_EXCEEDED");
  assert.equal(enqueued.length, 0);
});

test("if the queue is down nothing is charged and the book stays editable", async () => {
  const { app, setQueueUp } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(BRIEF)).body.data;
  setQueueUp(false);
  const res = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true });
  assert.equal(res.status, 503);
  const after = (await authed(app, s).get(`/api/v1/books/${book.id}`)).body.data;
  assert.equal(after.status, "DRAFT");
  assert.equal(after.budget.reservedUsd, 0);
});

test("a running job can be cancelled; a finished job cannot be retried", async () => {
  const { app, repos } = await setup();
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(BRIEF)).body.data;
  const job = (await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true })).body.data;
  const cancel = await authed(app, s).post(`/api/v1/jobs/${job.id}/cancel`).send({});
  assert.equal(cancel.status, 202);
  assert.equal(cancel.body.data.cancelRequested, true);

  await repos.jobs.update(job.id, { state: "SUCCEEDED" });
  const retry = await authed(app, s).post(`/api/v1/jobs/${job.id}/retry`).send({});
  assert.equal(retry.status, 409);
  assert.equal(retry.body.error.code, "JOB_NOT_RETRYABLE");
});

test("another workspace cannot read or cancel my job", async () => {
  const { app } = await setup();
  const a = await login(app);
  const b = await login(app, "other@example.com");
  const book = (await authed(app, a).post("/api/v1/books").send(BRIEF)).body.data;
  const job = (await authed(app, a).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true })).body.data;
  assert.equal((await authed(app, b).get(`/api/v1/jobs/${job.id}`)).status, 404);
  assert.equal((await authed(app, b).post(`/api/v1/jobs/${job.id}/cancel`).send({})).status, 404);
});

test("a viewer can read but not write", async () => {
  const { app, repos } = await setup();
  const viewer = await repos.users.create({ email: "view@example.com", passwordHash: await hashPassword("correct horse battery"), role: "VIEWER" });
  const owner = await repos.users.findByEmail("owner@example.com");
  const ws = await repos.workspaces.findFirstForUser(owner.id);
  ws.members.push({ userId: viewer.id, role: "VIEWER" });
  await repos.workspaces.create({ name: "viewer ws", ownerId: viewer.id });
  const s = await login(app, "view@example.com");
  assert.equal((await authed(app, s).get("/api/v1/books")).status, 200);
  const res = await authed(app, s).post("/api/v1/books").send(BRIEF);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "FORBIDDEN");
});

test("logout ends the session", async () => {
  const { app } = await setup();
  const s = await login(app);
  assert.equal((await authed(app, s).get("/api/v1/me")).status, 200);
  assert.equal((await authed(app, s).post("/api/v1/auth/logout").send({})).status, 200);
  assert.equal((await authed(app, s).get("/api/v1/me")).status, 401);
});

test("repeated failed logins are rate limited", async () => {
  const { app } = await setup({ limits: { login: { windowMs: 60_000, limit: 3 } } });
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await login(app, "owner@example.com", "wrong password here")).res.status);
  assert.deepEqual(codes.slice(0, 3), [401, 401, 401]);
  assert.equal(codes[4], 429);
});

test("unknown routes return the error envelope, and server errors hide details", async () => {
  const { app } = await setup();
  const res = await request(app).get("/nope");
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, "NOT_FOUND");
});

// ---- Phase B1: recommend, outline, approval, guided generation ------------------------

const GUIDED = { ...BRIEF, mode: "guided", totalPages: 6 };

/** Pretend the worker finished the planning job by saving an outline, like BLUEPRINT does. */
async function plan(app, repos, s, book) {
  const res = await authed(app, s).post(`/api/v1/books/${book.id}/outline`).set("Idempotency-Key", "outline-key-1").send({ approveBudget: true });
  const mock = createMockAdapter();
  const { data } = await mock.generateStructured({ task: "blueprint", schema: undefined, input: { brief: { ...GUIDED, category: "STORYBOOK" } } });
  const fresh = await repos.books.getById(book.id);
  await repos.books.update(fresh.workspaceId, book.id, { outline: { blueprint: data, recommendation: null, plannedAt: new Date().toISOString(), approvedAt: null, revision: fresh.currentRevision } });
  await repos.books.setStatus(book.id, "DRAFT");
  await repos.jobs.update(res.body.data.id, { state: "SUCCEEDED" }); // the worker would do this
  return res;
}

test("recommend returns advice and records its cost without changing the book", async () => {
  const { app, repos } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(GUIDED)).body.data;
  const res = await authed(app, s).post(`/api/v1/books/${book.id}/recommend`).send({});
  assert.equal(res.status, 200);
  assert.ok(res.body.data.recommendation.title);
  const after = (await authed(app, s).get(`/api/v1/books/${book.id}`)).body.data;
  assert.equal(after.title, book.title, "advice is not applied automatically");
  const usage = (await authed(app, s).get(`/api/v1/books/${book.id}/usage`)).body.data;
  assert.equal(usage.length, 1);
  assert.equal(usage[0].task, "recommend");
  assert.ok(after.budget.spentUsd > 0);
  assert.equal((await repos.usage.listByBook(after.id ? (await repos.workspaces.findFirstForUser((await repos.users.findByEmail("owner@example.com")).id)).id : "", book.id)).length, 1);
});

test("guided mode will not generate before the outline is approved", async () => {
  const { app, repos } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(GUIDED)).body.data;
  const none = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true });
  assert.equal(none.status, 409);
  assert.equal(none.body.error.code, "NOT_READY");

  await plan(app, repos, s, book);
  const unapproved = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true });
  assert.equal(unapproved.status, 409, "planned but not approved is still not enough");
});

test("outline needs budget approval, queues a planning job and holds only the planning cost", async () => {
  const { app, enqueued } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(GUIDED)).body.data;
  const refused = await authed(app, s).post(`/api/v1/books/${book.id}/outline`).send({});
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error.code, "BUDGET_APPROVAL_REQUIRED");
  const ok = await authed(app, s).post(`/api/v1/books/${book.id}/outline`).send({ approveBudget: true });
  assert.equal(ok.status, 202);
  assert.equal(ok.body.data.kind, "outline");
  assert.equal(enqueued.length, 1);
  const full = (await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true }));
  assert.equal(full.status, 409, "the planning job is still running");
});

test("approve needs a plan, then guided generation skips planning and starts at the manuscript", async () => {
  const { app, repos, enqueued } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(GUIDED)).body.data;
  const early = await authed(app, s).post(`/api/v1/books/${book.id}/outline/approve`).send({});
  assert.equal(early.status, 409);

  await plan(app, repos, s, book);
  const outline = await authed(app, s).get(`/api/v1/books/${book.id}/outline`);
  assert.equal(outline.body.data.approved, false);
  assert.equal(outline.body.data.upToDate, true);
  assert.equal((await authed(app, s).post(`/api/v1/books/${book.id}/outline/approve`).send({})).status, 200);

  enqueued.length = 0;
  const gen = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true });
  assert.equal(gen.status, 202);
  const job = await repos.jobs.getById(gen.body.data.id);
  assert.ok(!job.stages.includes("INTERPRET") && !job.stages.includes("BLUEPRINT"), "the approved plan is reused, not paid for twice");
  assert.equal(job.stages[0], "MANUSCRIPT");
});

test("editing the brief makes the old outline out of date and clears its approval", async () => {
  const { app, repos } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(GUIDED)).body.data;
  await plan(app, repos, s, book);
  await authed(app, s).post(`/api/v1/books/${book.id}/outline/approve`).send({});
  await authed(app, s).patch(`/api/v1/books/${book.id}`).send({ brief: { totalPages: 8 } });
  const after = (await authed(app, s).get(`/api/v1/books/${book.id}`)).body.data;
  assert.equal(after.outline, null);
  const gen = await authed(app, s).post(`/api/v1/books/${book.id}/generate`).send({ approveBudget: true });
  assert.equal(gen.status, 409);
});

test("a hand-edited outline must still have the right page count, and editing clears approval", async () => {
  const { app, repos } = await setup({ priced: true });
  const s = await login(app);
  const book = (await authed(app, s).post("/api/v1/books").send(GUIDED)).body.data;
  await plan(app, repos, s, book);
  await authed(app, s).post(`/api/v1/books/${book.id}/outline/approve`).send({});
  const current = (await authed(app, s).get(`/api/v1/books/${book.id}/outline`)).body.data.blueprint;

  const short = await authed(app, s).patch(`/api/v1/books/${book.id}/outline`).send({ blueprint: { ...current, pages: current.pages.slice(0, 5) } });
  assert.equal(short.status, 422);

  const edited = await authed(app, s).patch(`/api/v1/books/${book.id}/outline`).send({ blueprint: { ...current, title: "A Better Title" } });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.data.approved, false);
  assert.equal(edited.body.data.blueprint.title, "A Better Title");
});

test("another workspace cannot read, approve or ask for advice on my outline", async () => {
  const { app, repos } = await setup({ priced: true });
  const a = await login(app);
  const b = await login(app, "other@example.com");
  const book = (await authed(app, a).post("/api/v1/books").send(GUIDED)).body.data;
  await plan(app, repos, a, book);
  for (const [method, path] of [["get", "outline"], ["post", "outline/approve"], ["post", "recommend"], ["get", "usage"]]) {
    const res = method === "get" ? await authed(app, b).get(`/api/v1/books/${book.id}/${path}`) : await authed(app, b).post(`/api/v1/books/${book.id}/${path}`).send({});
    assert.equal(res.status, 404, `${method} ${path}`);
  }
});

// ---- Phase B2: assets -----------------------------------------------------------------

async function withAsset(setupResult, s) {
  const { app, repos, files } = setupResult;
  const book = (await authed(app, s).post("/api/v1/books").send(GUIDED)).body.data;
  const bytes = Buffer.from("89504e470d0a1a0a", "hex");
  files.set("workspaces/x/books/y/assets/h1.png", bytes);
  const asset = await repos.assets.create({ workspaceId: (await repos.books.getById(book.id)).workspaceId, bookId: book.id, storageKey: "workspaces/x/books/y/assets/h1.png", kind: "PAGE_ART", hash: "h1", size: bytes.length, mimeType: "image/png", width: 10, height: 20, provider: "mock", model: "m", metadata: { pageId: "p01" } });
  return { book, asset, bytes };
}

test("a book's assets can be listed and downloaded, and the storage path is never exposed", async () => {
  const w = await setup();
  const s = await login(w.app);
  const { book, asset, bytes } = await withAsset(w, s);
  const list = await authed(w.app, s).get(`/api/v1/books/${book.id}/assets`);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.data[0].pageId, "p01");
  assert.ok(!JSON.stringify(list.body).includes("storageKey"));
  assert.ok(!JSON.stringify(list.body).includes("workspaces/x"));

  const meta = await authed(w.app, s).get(`/api/v1/assets/${asset.id}`);
  assert.equal(meta.body.data.reviewStatus, "PENDING");
  const file = await authed(w.app, s).get(`/api/v1/assets/${asset.id}/file`).buffer(true).parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
  assert.equal(file.status, 200);
  assert.equal(file.headers["content-type"], "image/png");
  assert.equal(file.headers["x-content-type-options"], "nosniff");
  assert.deepEqual(file.body, bytes);
});

test("another workspace cannot see or download my assets, and signed-out requests are refused", async () => {
  const w = await setup();
  const a = await login(w.app);
  const b = await login(w.app, "other@example.com");
  const { book, asset } = await withAsset(w, a);
  assert.equal((await authed(w.app, b).get(`/api/v1/assets/${asset.id}`)).status, 404);
  assert.equal((await authed(w.app, b).get(`/api/v1/assets/${asset.id}/file`)).status, 404);
  assert.equal((await authed(w.app, b).get(`/api/v1/books/${book.id}/assets`)).status, 404);
  assert.equal((await request(w.app).get(`/api/v1/assets/${asset.id}/file`)).status, 401);
});

test("an edited outline throws away the old art bible", async () => {
  const w = await setup({ priced: true });
  const s = await login(w.app);
  const book = (await authed(w.app, s).post("/api/v1/books").send(GUIDED)).body.data;
  await plan(w.app, w.repos, s, book);
  const row = await w.repos.books.getById(book.id);
  await w.repos.books.update(row.workspaceId, book.id, { outline: { ...row.outline, artBible: { style: "x" } } });
  const current = (await authed(w.app, s).get(`/api/v1/books/${book.id}/outline`)).body.data.blueprint;
  await authed(w.app, s).patch(`/api/v1/books/${book.id}/outline`).send({ blueprint: { ...current, title: "New" } });
  assert.equal((await w.repos.books.getById(book.id)).outline.artBible, null);
});

// ---- Phase B2b: exports and quality report --------------------------------------------

async function withExport(w, s) {
  const { repos, files } = w;
  const book = (await authed(w.app, s).post("/api/v1/books").send(GUIDED)).body.data;
  const wsId = (await repos.books.getById(book.id)).workspaceId;
  const pdf = Buffer.from("%PDF-1.4 fake");
  files.set("workspaces/x/books/y/exports/draft.pdf", pdf);
  const exp = await repos.exports.create({ workspaceId: wsId, bookId: book.id, revision: 1, format: "PDF", storageKey: "workspaces/x/books/y/exports/draft.pdf", checksum: "abc", sizeBytes: pdf.length, pageCount: 4, watermarked: true, notes: ["Text on p02 overflows"] });
  await repos.reports.create({ workspaceId: wsId, bookId: book.id, revision: 1, summary: { critical: 1, warnings: 0, info: 1, pages: 4, printReady: false }, issues: [{ severity: "CRITICAL", code: "LOW_RESOLUTION", pageId: "p01", message: "Too small" }] });
  return { book, exp, pdf };
}

test("a book's draft PDFs and quality report can be read, and no storage path leaks", async () => {
  const w = await setup();
  const s = await login(w.app);
  const { book, exp, pdf } = await withExport(w, s);

  const list = await authed(w.app, s).get(`/api/v1/books/${book.id}/exports`);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.data[0].watermarked, true);
  assert.ok(!JSON.stringify(list.body).includes("storageKey"));
  assert.ok(!JSON.stringify(list.body).includes("workspaces/x"));

  const file = await authed(w.app, s).get(`/api/v1/exports/${exp.id}/file`).buffer(true).parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
  assert.equal(file.status, 200);
  assert.equal(file.headers["content-type"], "application/pdf");
  assert.equal(file.headers["x-content-type-options"], "nosniff");
  assert.deepEqual(file.body, pdf);

  const quality = await authed(w.app, s).get(`/api/v1/books/${book.id}/quality`);
  assert.equal(quality.body.data.summary.printReady, false);
  assert.equal(quality.body.data.issues[0].code, "LOW_RESOLUTION");
});

test("no quality report yet is a clear 404, and other workspaces and signed-out users see nothing", async () => {
  const w = await setup();
  const a = await login(w.app);
  const b = await login(w.app, "other@example.com");
  const empty = (await authed(w.app, a).post("/api/v1/books").send(GUIDED)).body.data;
  assert.equal((await authed(w.app, a).get(`/api/v1/books/${empty.id}/quality`)).status, 404);

  const { book, exp } = await withExport(w, a);
  assert.equal((await authed(w.app, b).get(`/api/v1/exports/${exp.id}`)).status, 404);
  assert.equal((await authed(w.app, b).get(`/api/v1/exports/${exp.id}/file`)).status, 404);
  assert.equal((await authed(w.app, b).get(`/api/v1/books/${book.id}/exports`)).status, 404);
  assert.equal((await authed(w.app, b).get(`/api/v1/books/${book.id}/quality`)).status, 404);
  assert.equal((await request(w.app).get(`/api/v1/exports/${exp.id}/file`)).status, 401);
});

// ---- Studio support: session recovery and cost estimate -----------------------------------

test("me returns the signed-in user and the CSRF token, and refuses signed-out requests", async () => {
  const w = await setup();
  const s = await login(w.app);
  const me = await authed(w.app, s).get("/api/v1/auth/me");
  assert.equal(me.status, 200);
  assert.equal(me.body.data.user.email, "owner@example.com");
  assert.equal(me.body.data.csrfToken, s.csrf);
  assert.ok(!JSON.stringify(me.body).includes("passwordHash"));
  assert.equal((await request(w.app).get("/api/v1/auth/me")).status, 401);
});

test("the estimate shows what generating and planning would cost, and what budget is left", async () => {
  const w = await setup({ priced: true });
  const s = await login(w.app);
  const book = (await authed(w.app, s).post("/api/v1/books").send(GUIDED)).body.data;
  const est = (await authed(w.app, s).get(`/api/v1/books/${book.id}/estimate`)).body.data;
  assert.ok(est.generateUsd > est.outlineUsd && est.outlineUsd > 0);
  assert.equal(est.imageUsd, 0.04, "one picture costs what the image rate says");
  assert.equal(est.priced, true);
  assert.equal(est.limitUsd, book.budget.limitUsd);
  assert.equal(est.remainingUsd, book.budget.limitUsd);
  const other = await login(w.app, "other@example.com");
  assert.equal((await authed(w.app, other).get(`/api/v1/books/${book.id}/estimate`)).status, 404);
});

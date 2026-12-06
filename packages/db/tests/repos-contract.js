import { test } from "node:test";
import assert from "node:assert/strict";
import { usdToMicros } from "../src/money.js";
import { CATEGORY_REGISTRY } from "../src/seed-data.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const brief = { prompt: "A rabbit discovers courage", totalPages: 4 };

/**
 * One behaviour suite, run against both the in-memory and MongoDB repositories,
 * so the fast test double can never drift from the real thing.
 */
export function runReposContract(name, makeRepos) {
  async function world() {
    const repos = await makeRepos();
    const a = await repos.users.create({ email: "a@example.com", passwordHash: "h" });
    const b = await repos.users.create({ email: "b@example.com", passwordHash: "h" });
    const wsA = await repos.workspaces.create({ name: "A", ownerId: a.id });
    const wsB = await repos.workspaces.create({ name: "B", ownerId: b.id });
    return { repos, a, b, wsA, wsB };
  }

  test(`[${name}] users: unique email, case-insensitive lookup`, async () => {
    const { repos } = await world();
    assert.equal((await repos.users.findByEmail("A@Example.com")).email, "a@example.com");
    await assert.rejects(() => repos.users.create({ email: "a@example.com", passwordHash: "x" }), (e) => e.code === "DUPLICATE");
    assert.equal(await repos.users.findByEmail("nobody@example.com"), null);
    assert.equal(await repos.users.findById("not-an-id"), null);
  });

  test(`[${name}] sessions: only a hash is kept, expiry and destroy work`, async () => {
    const { repos, a, wsA } = await world();
    const s = await repos.sessions.create({ userId: a.id, workspaceId: wsA.id, ttlMs: 60_000 });
    const found = await repos.sessions.find(s.sid);
    assert.equal(found.userId, a.id);
    assert.equal(found.csrfToken, s.csrfToken);
    assert.equal(await repos.sessions.find("wrong-sid"), null);
    await repos.sessions.destroy(s.sid);
    assert.equal(await repos.sessions.find(s.sid), null);
    const short = await repos.sessions.create({ userId: a.id, workspaceId: wsA.id, ttlMs: 30 });
    await sleep(80);
    assert.equal(await repos.sessions.find(short.sid), null);
  });

  test(`[${name}] books: workspace isolation on every private call`, async () => {
    const { repos, wsA, wsB } = await world();
    const book = await repos.books.create(wsA.id, { title: "Mine", brief, limitMicros: usdToMicros(5) });
    assert.equal((await repos.books.get(wsA.id, book.id)).title, "Mine");
    assert.equal(await repos.books.get(wsB.id, book.id), null);
    assert.equal(await repos.books.update(wsB.id, book.id, { title: "Stolen" }), null);
    assert.equal(await repos.books.archive(wsB.id, book.id), false);
    assert.equal((await repos.books.list(wsB.id)).length, 0);
    assert.equal((await repos.books.list(wsA.id)).length, 1);
  });

  test(`[${name}] books: a brief change starts a new revision, archive hides the book`, async () => {
    const { repos, wsA } = await world();
    const book = await repos.books.create(wsA.id, { title: "T", brief, limitMicros: 1 });
    assert.equal(book.currentRevision, 1);
    assert.equal((await repos.books.update(wsA.id, book.id, { title: "Renamed" })).currentRevision, 1);
    const changed = await repos.books.update(wsA.id, book.id, { brief: { ...brief, totalPages: 8 } });
    assert.equal(changed.currentRevision, 2);
    assert.equal(changed.brief.totalPages, 8);
    assert.equal(await repos.books.archive(wsA.id, book.id), true);
    assert.equal(await repos.books.get(wsA.id, book.id), null);
    assert.equal((await repos.books.getById(book.id)).id, book.id);
  });

  test(`[${name}] budget: reserve stops at the limit, even under concurrency`, async () => {
    const { repos, wsA } = await world();
    const book = await repos.books.create(wsA.id, { title: "Budget", brief, limitMicros: usdToMicros(5) });
    assert.equal(await repos.books.reserve(book.id, usdToMicros(4)), true);
    assert.equal(await repos.books.reserve(book.id, usdToMicros(2)), false);
    const settled = await repos.books.settle(book.id, usdToMicros(4), usdToMicros(3.5));
    assert.equal(settled.budget.reservedMicros, 0);
    assert.equal(settled.budget.spentMicros, usdToMicros(3.5));
    // $1.50 is left: exactly one $1 reservation fits.
    const results = await Promise.all(Array.from({ length: 6 }, () => repos.books.reserve(book.id, usdToMicros(1))));
    assert.equal(results.filter(Boolean).length, 1);
  });

  test(`[${name}] pages: replaceAll then list in order`, async () => {
    const { repos, wsA } = await world();
    const book = await repos.books.create(wsA.id, { title: "P", brief, limitMicros: 1 });
    const scene = { widthMm: 210, heightMm: 297, background: "#FFFFFF", elements: [] };
    await repos.pages.replaceAll(wsA.id, book.id, [
      { id: "p02", order: 2, type: "STORY", scene },
      { id: "p01", order: 1, type: "FRONT_COVER", scene },
    ]);
    assert.deepEqual((await repos.pages.list(wsA.id, book.id)).map((p) => p.pageId), ["p01", "p02"]);
    await repos.pages.replaceAll(wsA.id, book.id, [{ id: "p01", order: 1, type: "FRONT_COVER", scene }]);
    assert.equal((await repos.pages.list(wsA.id, book.id)).length, 1);
  });

  test(`[${name}] jobs: idempotency key returns the same job, scoped by workspace`, async () => {
    const { repos, wsA, wsB } = await world();
    const book = await repos.books.create(wsA.id, { title: "J", brief, limitMicros: 1 });
    const doc = { workspaceId: wsA.id, bookId: book.id, revision: 1, idempotencyKey: "key-12345678", stages: ["INTERPRET", "BLUEPRINT"] };
    const first = await repos.jobs.create(doc);
    const second = await repos.jobs.create(doc);
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(second.job.id, first.job.id);
    assert.equal(first.job.progress.total, 2);
    assert.equal(await repos.jobs.get(wsB.id, first.job.id), null);
    assert.equal((await repos.jobs.get(wsA.id, first.job.id)).state, "QUEUED");
    assert.equal((await repos.jobs.listByBook(wsA.id, book.id)).length, 1);
    const updated = await repos.jobs.update(first.job.id, { state: "RUNNING", stage: "INTERPRET" });
    assert.equal(updated.state, "RUNNING");
  });

  test(`[${name}] steps: getOrCreate is idempotent and updates stick`, async () => {
    const { repos, wsA } = await world();
    const book = await repos.books.create(wsA.id, { title: "S", brief, limitMicros: 1 });
    const { job } = await repos.jobs.create({ workspaceId: wsA.id, bookId: book.id, revision: 1, idempotencyKey: "key-abcdefgh", stages: ["INTERPRET"] });
    const args = { jobId: job.id, workspaceId: wsA.id, bookId: book.id, revision: 1, stage: "INTERPRET" };
    const s1 = await repos.steps.getOrCreate(args);
    const s2 = await repos.steps.getOrCreate(args);
    assert.equal(s2.id, s1.id);
    assert.equal(s1.state, "QUEUED");
    await repos.steps.update(s1.id, { state: "RUNNING", attempts: 1 });
    assert.equal((await repos.steps.get(s1.id)).attempts, 1);
    assert.equal((await repos.steps.listByJob(job.id)).length, 1);
    assert.ok((await repos.steps.listByState(["RUNNING"])).some((s) => s.id === s1.id));
    assert.equal((await repos.steps.listByState(["FAILED"])).some((s) => s.id === s1.id), false);
  });

  test(`[${name}] usage: records are kept per workspace and book, failures included`, async () => {
    const { repos, wsA, wsB } = await world();
    const book = await repos.books.create(wsA.id, { title: "T", brief, limitMicros: 5_000_000 });
    await repos.usage.record({ workspaceId: wsA.id, bookId: book.id, kind: "blueprint", provider: "mock", model: "m", units: { inputTokens: 10, outputTokens: 20, images: 0 }, actualMicros: 1234, ok: true });
    await repos.usage.record({ workspaceId: wsA.id, bookId: book.id, kind: "manuscript", provider: "mock", model: "m", units: { inputTokens: 5, outputTokens: 0, images: 0 }, actualMicros: 50, ok: false, error: { code: "INVALID_JSON", message: "bad" } });
    const rows = await repos.usage.listByBook(wsA.id, book.id);
    assert.equal(rows.length, 2);
    assert.equal(rows.reduce((n, r) => n + r.actualMicros, 0), 1284);
    assert.equal(rows[1].ok, false);
    assert.equal(rows[1].error.code, "INVALID_JSON");
    assert.equal((await repos.usage.listByBook(wsB.id, book.id)).length, 0, "another workspace sees nothing");
  });

  test(`[${name}] assets: stored per book, found by hash, workspace scoped; pages keep text when art is attached`, async () => {
    const { repos, wsA, wsB } = await world();
    const book = await repos.books.create(wsA.id, { title: "T", brief, limitMicros: 5_000_000 });
    await repos.pages.replaceAll(wsA.id, book.id, [{ id: "p01", order: 1, type: "STORY", content: { text: "Hello" }, scene: { widthMm: 210, heightMm: 297, background: "#FFF", elements: [] } }]);
    const asset = await repos.assets.create({ workspaceId: wsA.id, bookId: book.id, storageKey: "k/a.png", hash: "h1", kind: "PAGE_ART", mimeType: "image/png", width: 10, height: 20, size: 99, prompt: "p", provider: "mock", model: "m", metadata: { pageId: "p01" } });
    assert.ok(asset.id);
    assert.equal((await repos.assets.get(wsA.id, asset.id)).hash, "h1");
    assert.equal(await repos.assets.get(wsB.id, asset.id), null, "another workspace cannot read it");
    assert.equal((await repos.assets.findByHash(wsA.id, book.id, "h1")).id, asset.id);
    assert.equal(await repos.assets.findByHash(wsA.id, book.id, "nope"), null);
    assert.equal((await repos.assets.listByBook(wsA.id, book.id)).length, 1);
    assert.equal((await repos.assets.listByBook(wsB.id, book.id)).length, 0);

    await repos.pages.update(wsA.id, book.id, "p01", { assetIds: [asset.id], content: { text: "Hello", heroAssetId: asset.id } });
    const [page] = await repos.pages.list(wsA.id, book.id);
    assert.deepEqual(page.assetIds, [asset.id]);
    assert.equal(page.content.text, "Hello");
    assert.equal(page.content.heroAssetId, asset.id);
    assert.equal(await repos.pages.update(wsA.id, book.id, "p99", { assetIds: [] }), null);
  });

  test(`[${name}] reports and exports: newest first, workspace scoped; pages accept a new scene`, async () => {
    const { repos, wsA, wsB } = await world();
    const book = await repos.books.create(wsA.id, { title: "T", brief, limitMicros: 5_000_000 });
    await repos.pages.replaceAll(wsA.id, book.id, [{ id: "p01", order: 1, type: "STORY", content: { text: "Hello" }, scene: { widthMm: 210, heightMm: 297, background: "#FFFFFF", elements: [] } }]);
    const scene = { widthMm: 210, heightMm: 297, background: "#FFF9E8", elements: [{ id: "a", type: "shape", shape: "rect", x: 0, y: 0, w: 5, h: 5 }] };
    await repos.pages.update(wsA.id, book.id, "p01", { scene });
    const [page] = await repos.pages.list(wsA.id, book.id);
    assert.equal(page.scene.background, "#FFF9E8");
    assert.equal(page.content.text, "Hello");

    assert.equal(await repos.reports.latest(wsA.id, book.id), null);
    await repos.reports.create({ workspaceId: wsA.id, bookId: book.id, revision: 1, summary: { critical: 1 }, issues: [{ pageId: "p01", severity: "CRITICAL", code: "X", message: "first" }] });
    await repos.reports.create({ workspaceId: wsA.id, bookId: book.id, revision: 2, summary: { critical: 0 }, issues: [] });
    assert.equal((await repos.reports.latest(wsA.id, book.id)).revision, 2);
    assert.equal(await repos.reports.latest(wsB.id, book.id), null);

    const e1 = await repos.exports.create({ workspaceId: wsA.id, bookId: book.id, revision: 1, format: "PDF", storageKey: "k/1.pdf", checksum: "c1", sizeBytes: 10, pageCount: 1 });
    await repos.exports.create({ workspaceId: wsA.id, bookId: book.id, revision: 2, format: "PDF", storageKey: "k/2.pdf", checksum: "c2", sizeBytes: 11, pageCount: 1 });
    const list = await repos.exports.listByBook(wsA.id, book.id);
    assert.equal(list.length, 2);
    assert.equal(list[0].revision, 2, "newest first");
    assert.equal((await repos.exports.get(wsA.id, e1.id)).storageKey, "k/1.pdf");
    assert.equal(await repos.exports.get(wsB.id, e1.id), null);
    assert.equal((await repos.exports.listByBook(wsB.id, book.id)).length, 0);
  });

  test(`[${name}] registry: upsert twice does not duplicate`, async () => {
    const { repos } = await world();
    await repos.categories.upsertMany(CATEGORY_REGISTRY);
    await repos.categories.upsertMany(CATEGORY_REGISTRY);
    assert.equal((await repos.categories.list()).length, CATEGORY_REGISTRY.length);
  });

  test(`[${name}] ping reports healthy`, async () => {
    const { repos } = await world();
    assert.equal((await repos.ping()).ok, true);
  });
}

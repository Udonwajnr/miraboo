import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { loadEnv } from "@mirabo/contracts";
import { createMemoryRepos, hashPassword, seedRegistry } from "@mirabo/db";
import { createMockAdapter } from "@mirabo/ai";
import { createApp } from "../src/app.js";

const env = loadEnv({
  NODE_ENV: "test",
  AI_MODE: "demo",
  SESSION_SECRET: "x".repeat(40),
  STUDIO_ORIGIN: "http://localhost:3000",
  PORT: "4000",
});
const BRIEF = {
  prompt: "A rabbit named Milo learns to be brave",
  totalPages: 12,
  budgetUsd: 5,
  artDirection: { style: "soft watercolour" },
};

async function setup() {
  const repos = createMemoryRepos();
  await seedRegistry(repos);
  const user = await repos.users.create({
    email: "owner@example.com",
    passwordHash: await hashPassword("correct horse battery"),
  });
  await repos.workspaces.create({ name: "W", ownerId: user.id });
  const queue = { enqueue: async () => {}, ping: async () => ({ ok: true }) };
  const storage = {
    healthCheck: async () => ({ ok: true }),
    get: async () => Buffer.alloc(0),
    put: async () => {},
  };
  let calls = 0;
  const adapter = createMockAdapter();
  const counting = {
    ...adapter,
    generateStructured: async (a) => {
      calls++;
      return adapter.generateStructured(a);
    },
  };
  const app = createApp({ env, repos, queue, storage, ai: counting });
  const login = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: "owner@example.com", password: "correct horse battery" });
  const cookie = login.headers["set-cookie"]
    .map((c) => c.split(";")[0])
    .join("; ");
  const csrf = login.body.data.csrfToken;
  const me = await request(app).get("/api/v1/me").set("Cookie", cookie);
  const s = {
    workspaceId: me.body.data.workspaceId,
    get: (p) => request(app).get(p).set("Cookie", cookie),
    post: (p) =>
      request(app).post(p).set("Cookie", cookie).set("x-csrf-token", csrf),
  };
  return { repos, s, calls: () => calls };
}

test("the category list carries everything the form needs, and disabled ones say coming soon", async () => {
  const { s } = await setup();
  const res = await s.get("/api/v1/categories");
  const list = res.body.data;
  assert.equal(list.length, 18);
  const story = list.find((c) => c.key === "STORYBOOK");
  assert.equal(story.status, "enabled");
  assert.equal(story.group, "Stories");
  assert.ok(
    story.subcategories.length &&
      story.options.length &&
      story.defaults.pageCount,
  );
  const coloring = list.find((c) => c.key === "COLORING_CHILD");
  assert.equal(coloring.status, "enabled");
  assert.equal(
    list.find((c) => c.key === "MATH_WORKBOOK").status,
    "coming_soon",
  );
  assert.deepEqual(coloring.aliases, ["KIDS_COLORING_BOOK"]);
  assert.deepEqual(
    list
      .filter((c) => c.enabled)
      .map((c) => c.key)
      .sort(),
    ["COLORING_ADULT", "COLORING_CHILD", "PRESCHOOL_WORKBOOK", "STORYBOOK"],
  );
});

test("a disabled category is refused before anything is created, under its old name or its new one", async () => {
  const { s, repos } = await setup();
  for (const category of ["MATH_WORKBOOK", "BEDTIME_STORY", "WORD_PUZZLE"]) {
    const res = await s.post("/api/v1/books").send({ ...BRIEF, category });
    assert.equal(res.status, 422, category);
    assert.match(JSON.stringify(res.body), /not enabled yet/);
  }
  assert.equal((await repos.books.list(s.workspaceId)).length, 0);
  const est = await s
    .post("/api/v1/books/estimate")
    .send({ ...BRIEF, category: "MATH_WORKBOOK" });
  assert.equal(est.status, 422);
});

test("estimate is worked out by the server, needs no book, and changes when settings change", async () => {
  const { s, repos } = await setup();
  const a = await s
    .post("/api/v1/books/estimate")
    .send({ ...BRIEF, category: "STORYBOOK" });
  assert.equal(a.status, 200);
  assert.equal(a.body.data.pages, 12);
  assert.equal(a.body.data.imageCalls, 16);
  assert.match(a.body.data.fingerprint, /^[0-9a-f]{64}$/);
  const same = await s
    .post("/api/v1/books/estimate")
    .send({ ...BRIEF, category: "STORYBOOK" });
  assert.equal(same.body.data.fingerprint, a.body.data.fingerprint);
  const more = await s
    .post("/api/v1/books/estimate")
    .send({ ...BRIEF, category: "STORYBOOK", totalPages: 20 });
  assert.notEqual(more.body.data.fingerprint, a.body.data.fingerprint);
  assert.equal(more.body.data.imageCalls, 24);
  const sized = await s
    .post("/api/v1/books/estimate")
    .send({ ...BRIEF, category: "STORYBOOK", pageSize: "A5" });
  assert.notEqual(sized.body.data.fingerprint, a.body.data.fingerprint);
  assert.equal(
    (await repos.books.list(s.workspaceId)).length,
    0,
    "estimating never creates a book",
  );
});

test("the advisor needs a yes to the price first, and calls the model only after it", async () => {
  const { s, calls } = await setup();
  const no = await s
    .post("/api/v1/books/recommend")
    .send({ prompt: "A bedtime story about a fox" });
  assert.equal(no.status, 422);
  assert.equal(no.body.error.code, "BUDGET_APPROVAL_REQUIRED");
  assert.ok("estimatedCostUsd" in no.body.error.details);
  assert.equal(calls(), 0, "no provider call without approval");
  const yes = await s
    .post("/api/v1/books/recommend")
    .send({ prompt: "A bedtime story about a fox", approveBudget: true });
  assert.equal(yes.status, 200);
  assert.equal(calls(), 1);
});

test("the advisor only suggests enabled categories, fills defaults, keeps the cost out of the answer, and creates nothing", async () => {
  const { s, repos } = await setup();
  const story = await s
    .post("/api/v1/books/recommend")
    .send({ prompt: "A story about a brave rabbit", approveBudget: true });
  const rec = story.body.data.recommendation;
  assert.equal(rec.category, "STORYBOOK");
  assert.equal(rec.pageCount, 32);
  assert.equal(rec.size, "SQUARE_85");
  assert.equal(rec.artStyle, "WATERCOLOR");
  assert.equal(
    "cost" in rec || "price" in rec || "estimatedCostUsd" in rec,
    false,
  );
  const colouring = await s
    .post("/api/v1/books/recommend")
    .send({ prompt: "Farm animals to colour", approveBudget: true });
  assert.equal(colouring.body.data.recommendation.category, "COLORING_CHILD");
  assert.equal((await repos.books.list(s.workspaceId)).length, 0);
});

test("the form options list the styles and sizes", async () => {
  const { s } = await setup();
  const res = await s.get("/api/v1/books/options");
  assert.equal(res.status, 200);
  assert.ok(res.body.data.artStyles.length >= 14);
  assert.ok(
    res.body.data.pageSizes.some((p) => p.key === "A5" && p.widthMm === 148),
  );
  assert.ok(res.body.data.pageSizes.some((p) => p.key === "CUSTOM"));
  assert.equal(
    res.body.data.pageSizes.some(
      (p) => p.key === "SQUARE" || p.key === "LANDSCAPE",
    ),
    false,
    "legacy sizes still work for old books but are not offered for new ones",
  );
  assert.deepEqual(res.body.data.groups[0], "Learning");
});

test("an approval goes stale when the settings change", async () => {
  const { s } = await setup();
  const created = await s
    .post("/api/v1/books")
    .send({ ...BRIEF, category: "STORYBOOK" });
  const id = created.body.data.id;
  const est = await s
    .post("/api/v1/books/estimate")
    .send({ ...BRIEF, category: "STORYBOOK" });
  const fresh = await s
    .post(`/api/v1/books/${id}/outline`)
    .send({ approveBudget: true, fingerprint: est.body.data.fingerprint });
  assert.equal(fresh.status, 202, JSON.stringify(fresh.body));
  const other = await s
    .post("/api/v1/books/estimate")
    .send({ ...BRIEF, category: "STORYBOOK", totalPages: 40 });
  const created2 = await s
    .post("/api/v1/books")
    .send({ ...BRIEF, category: "STORYBOOK" });
  const stale = await s
    .post(`/api/v1/books/${created2.body.data.id}/outline`)
    .send({ approveBudget: true, fingerprint: other.body.data.fingerprint });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, "STALE_APPROVAL");
});

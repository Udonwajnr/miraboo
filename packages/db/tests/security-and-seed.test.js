import { test } from "node:test";
import assert from "node:assert/strict";
import { pageSchema, briefSchema, CATEGORY_KEYS } from "@mirabo/contracts";
import {
  hashPassword,
  verifyPassword,
  safeEqual,
  sha256,
  CATEGORY_REGISTRY,
  TEMPLATE_REGISTRY,
  DEMO_BRIEF,
  buildDemoPages,
  createMemoryRepos,
  ensureOwner,
  seedRegistry,
  seedDemoBook,
} from "../src/index.js";

test("passwords are hashed with a random salt and verified in constant time", async () => {
  const h1 = await hashPassword("correct horse");
  const h2 = await hashPassword("correct horse");
  assert.notEqual(h1, h2);
  assert.ok(h1.startsWith("scrypt$"));
  assert.equal(await verifyPassword("correct horse", h1), true);
  assert.equal(await verifyPassword("wrong", h1), false);
  assert.equal(await verifyPassword("x", "garbage"), false);
  assert.equal(await verifyPassword(undefined, h1), false);
});

test("safeEqual and sha256 behave", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
  assert.equal(sha256("a").length, 64);
});

test("the registry covers every category key exactly once", () => {
  assert.deepEqual(
    [...CATEGORY_REGISTRY.map((c) => c.key)].sort(),
    [...CATEGORY_KEYS].sort(),
  );
  const enabled = CATEGORY_REGISTRY.filter((c) => c.enabled)
    .map((c) => c.key)
    .sort();
  assert.deepEqual(enabled, [
    "COLORING_ADULT",
    "COLORING_CHILD",
    "PRESCHOOL_WORKBOOK",
    "STORYBOOK",
  ]);
});

test("there are at least 10 templates, each pointing at real categories and page types", () => {
  assert.ok(TEMPLATE_REGISTRY.length >= 10);
  for (const t of TEMPLATE_REGISTRY) {
    for (const c of t.categories)
      assert.ok(CATEGORY_KEYS.includes(c), `${t.key}: ${c}`);
    assert.ok(t.slots.length > 0);
    for (const s of t.slots)
      assert.ok(
        s.x >= 0 &&
          s.y >= 0 &&
          s.x + s.w <= t.widthMm &&
          s.y + s.h <= t.heightMm,
        `${t.key}/${s.id} fits the page`,
      );
  }
});

test("the demo brief and pages satisfy the shared contracts", () => {
  briefSchema.parse(DEMO_BRIEF);
  const pages = buildDemoPages();
  assert.equal(pages.length, DEMO_BRIEF.totalPages);
  for (const p of pages) pageSchema.parse(p);
  assert.deepEqual(
    pages.map((p) => p.type),
    ["FRONT_COVER", "STORY", "STORY", "BACK_COVER"],
  );
});

test("seeding is safe to repeat: one owner, one demo book", async () => {
  const repos = createMemoryRepos();
  const first = await ensureOwner(repos, {
    email: "Owner@Example.com",
    password: "pw-12345678",
  });
  const again = await ensureOwner(repos, {
    email: "owner@example.com",
    password: "pw-12345678",
  });
  assert.equal(first.created, true);
  assert.equal(again.created, false);
  assert.equal(again.workspace.id, first.workspace.id);
  await seedRegistry(repos);
  await seedRegistry(repos);
  assert.equal(
    (await repos.categories.list()).length,
    CATEGORY_REGISTRY.length,
  );
  const book1 = await seedDemoBook(repos, first.workspace.id);
  const book2 = await seedDemoBook(repos, first.workspace.id);
  assert.equal(book1.created, true);
  assert.equal(book2.created, false);
  assert.equal(
    (await repos.pages.list(first.workspace.id, book1.book.id)).length,
    4,
  );
});

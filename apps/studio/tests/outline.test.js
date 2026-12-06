import { test } from "node:test";
import assert from "node:assert/strict";
import { movePage, renumber, PAGE_TYPES, pageTypeName } from "../src/lib/outline.js";

const pages = ["p01", "p02", "p03", "p04"].map((id, i) => ({ id, order: i + 1, type: "STORY" }));

test("moving a page keeps its id and renumbers the order", () => {
  const next = movePage(pages, 1, 2);
  assert.deepEqual(next.map((p) => p.id), ["p01", "p03", "p02", "p04"]);
  assert.deepEqual(next.map((p) => p.order), [1, 2, 3, 4]);
  assert.deepEqual(pages.map((p) => p.id), ["p01", "p02", "p03", "p04"], "the original is not changed");
});

test("moving past either end does nothing", () => {
  assert.equal(movePage(pages, 0, -1), pages);
  assert.equal(movePage(pages, 3, 4), pages);
});

test("renumber fixes any order", () => {
  assert.deepEqual(renumber([{ id: "a", order: 9 }, { id: "b", order: 3 }]).map((p) => p.order), [1, 2]);
});

test("page types read as plain words", () => {
  assert.equal(pageTypeName("PARENT_GUIDE"), "parent guide");
  assert.ok(PAGE_TYPES.includes("TRACING") && PAGE_TYPES.includes("ANSWER_KEY"));
});

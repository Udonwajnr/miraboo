import { test } from "node:test";
import assert from "node:assert/strict";
import { moveBox, resizeBox, nudge, restack, updateElement, removeElement, createHistory, commit, undo, redo, canUndo, canRedo, pxToMm, nearEdge, isSameScene, MIN_SIZE_MM } from "../src/lib/editor.js";

const scene = { widthMm: 210, heightMm: 297, background: "#FFFFFF", elements: [
  { id: "a", type: "text", x: 20, y: 20, w: 100, h: 40, zIndex: 1 },
  { id: "b", type: "image", x: 0, y: 0, w: 210, h: 297, zIndex: 0 },
  { id: "c", type: "text", x: 50, y: 50, w: 30, h: 30, zIndex: 2, locked: true },
] };
const box = { x: 20, y: 20, w: 100, h: 40 };

test("pixels become millimetres from the canvas width", () => {
  assert.equal(pxToMm(210, 420, 210), 105);
});

test("moving keeps the whole box on the page", () => {
  assert.deepEqual(moveBox(box, 10, 5, scene), { ...box, x: 30, y: 25 });
  assert.equal(moveBox(box, -500, -500, scene).x, 0);
  assert.equal(moveBox(box, -500, -500, scene).y, 0);
  assert.equal(moveBox(box, 999, 999, scene).x, 110);
  assert.equal(moveBox(box, 999, 999, scene).y, 257);
});

test("dragging the east handle only changes the width", () => {
  assert.deepEqual(resizeBox(box, "e", 15, 99, scene), { ...box, w: 115 });
});

test("dragging the north west handle moves the corner and keeps the opposite one fixed", () => {
  const r = resizeBox(box, "nw", -10, -5, scene);
  assert.equal(r.x, 10); assert.equal(r.y, 15);
  assert.equal(r.x + r.w, 120); assert.equal(r.y + r.h, 60);
});

test("a box cannot shrink below the minimum or flip over", () => {
  const r = resizeBox(box, "e", -500, 0, scene);
  assert.equal(r.w, MIN_SIZE_MM);
  assert.equal(r.x, 20);
  const l = resizeBox(box, "w", 500, 0, scene);
  assert.equal(l.w, MIN_SIZE_MM);
  assert.equal(l.x + l.w, 120);
});

test("a box cannot grow off the page", () => {
  const r = resizeBox(box, "se", 999, 999, scene);
  assert.equal(r.x + r.w, 210);
  assert.equal(r.y + r.h, 297);
});

test("corner dragging can keep the picture's shape", () => {
  const r = resizeBox({ x: 10, y: 10, w: 100, h: 50 }, "se", 40, 0, scene, { keepRatio: true });
  assert.equal(r.w, 140);
  assert.equal(r.h, 70);
});

test("arrow keys nudge by 1 mm, Shift by 5, and a locked element stays put", () => {
  assert.equal(nudge(scene, "a", "ArrowRight").elements[0].x, 21);
  assert.equal(nudge(scene, "a", "ArrowDown", true).elements[0].y, 25);
  assert.equal(nudge(scene, "c", "ArrowRight"), scene);
  assert.equal(nudge(scene, "a", "Enter"), scene);
  assert.equal(nudge(scene, "zzz", "ArrowLeft"), scene);
});

test("bring to front and send to back change only the stacking order", () => {
  assert.equal(restack(scene, "b", "front").elements[1].zIndex, 3);
  assert.equal(restack(scene, "c", "back").elements[2].zIndex, -1);
});

test("update and remove leave the original scene untouched", () => {
  const next = updateElement(scene, "a", { text: "Hi" });
  assert.equal(next.elements[0].text, "Hi");
  assert.equal(scene.elements[0].text, undefined);
  assert.equal(removeElement(scene, "a").elements.length, 2);
  assert.equal(scene.elements.length, 3);
});

test("undo and redo walk back and forward, and a new change drops the redo trail", () => {
  let h = createHistory(scene);
  assert.equal(canUndo(h), false);
  const s1 = updateElement(scene, "a", { x: 30 });
  const s2 = updateElement(s1, "a", { x: 40 });
  h = commit(commit(h, s1), s2);
  assert.equal(h.present.elements[0].x, 40);
  h = undo(h);
  assert.equal(h.present.elements[0].x, 30);
  assert.equal(canRedo(h), true);
  h = redo(h);
  assert.equal(h.present.elements[0].x, 40);
  h = undo(undo(h));
  assert.equal(h.present, scene);
  h = undo(h);
  assert.equal(h.present, scene, "nothing left to undo");
  h = commit(h, updateElement(scene, "a", { x: 99 }));
  assert.equal(canRedo(h), false);
});

test("committing the same scene again adds no history", () => {
  const h = createHistory(scene);
  assert.equal(commit(h, scene), h);
});

test("edge warning and scene comparison", () => {
  assert.equal(nearEdge(scene, { x: 4, y: 40, w: 50, h: 10 }), true);
  assert.equal(nearEdge(scene, { x: 40, y: 40, w: 50, h: 10 }), false);
  assert.equal(isSameScene(scene, structuredClone(scene)), true);
  assert.equal(isSameScene(scene, updateElement(scene, "a", { x: 1 })), false);
});

test("typing in one field counts as one undo step, a different field starts a new one", () => {
  let h = createHistory(scene);
  h = commit(h, updateElement(scene, "a", { text: "H" }), { key: "text-a", now: 1000 });
  h = commit(h, updateElement(h.present, "a", { text: "He" }), { key: "text-a", now: 1300 });
  h = commit(h, updateElement(h.present, "a", { text: "Hey" }), { key: "text-a", now: 1600 });
  assert.equal(h.past.length, 1);
  h = commit(h, updateElement(h.present, "a", { x: 40 }), { key: "x-a", now: 1700 });
  assert.equal(h.past.length, 2);
  h = commit(h, updateElement(h.present, "a", { text: "Hey!" }), { key: "text-a", now: 9000 });
  assert.equal(h.past.length, 3, "a long pause starts a new step");
  assert.equal(undo(undo(undo(h))).present, scene);
});

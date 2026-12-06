// Page editing logic with no screen in it, so it can be tested on its own.
// Everything is in millimetres, like the scene itself.

export const MIN_SIZE_MM = 4;
export const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

const round = (n) => Math.round(n * 100) / 100;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export const pxToMm = (px, canvasWidthPx, sceneWidthMm) => (px / canvasWidthPx) * sceneWidthMm;

/** Move a box, keeping all of it on the page. */
export function moveBox(box, dx, dy, scene) {
  return {
    ...box,
    x: round(clamp(box.x + dx, 0, Math.max(0, scene.widthMm - box.w))),
    y: round(clamp(box.y + dy, 0, Math.max(0, scene.heightMm - box.h))),
  };
}

/**
 * Drag one handle. Opposite edges stay where they are. A box never gets smaller than
 * MIN_SIZE_MM and never leaves the page. With `keepRatio`, corner handles keep the shape.
 */
export function resizeBox(box, handle, dx, dy, scene, { keepRatio = false } = {}) {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;
  if (handle.includes("w")) left += dx;
  if (handle.includes("e")) right += dx;
  if (handle.includes("n")) top += dy;
  if (handle.includes("s")) bottom += dy;

  if (keepRatio && handle.length === 2) {
    const ratio = box.w / box.h;
    const w = right - left;
    const h = bottom - top;
    // Follow whichever side moved more, so the corner feels attached to the pointer.
    if (Math.abs(dx) >= Math.abs(dy * ratio)) {
      const nh = w / ratio;
      if (handle.includes("n")) top = bottom - nh; else bottom = top + nh;
    } else {
      const nw = h * ratio;
      if (handle.includes("w")) left = right - nw; else right = left + nw;
    }
  }

  left = clamp(left, 0, scene.widthMm);
  right = clamp(right, 0, scene.widthMm);
  top = clamp(top, 0, scene.heightMm);
  bottom = clamp(bottom, 0, scene.heightMm);
  if (right - left < MIN_SIZE_MM) { if (handle.includes("w")) left = right - MIN_SIZE_MM; else right = left + MIN_SIZE_MM; }
  if (bottom - top < MIN_SIZE_MM) { if (handle.includes("n")) top = bottom - MIN_SIZE_MM; else bottom = top + MIN_SIZE_MM; }
  left = Math.max(0, left); top = Math.max(0, top);
  right = Math.min(scene.widthMm, right); bottom = Math.min(scene.heightMm, bottom);
  return { ...box, x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
}

export const findElement = (scene, id) => scene.elements.find((e) => e.id === id) ?? null;

export const updateElement = (scene, id, patch) => ({ ...scene, elements: scene.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) });

export const removeElement = (scene, id) => ({ ...scene, elements: scene.elements.filter((e) => e.id !== id) });

/** Bring forward or send back: the element takes a z-index just past all the others. */
export function restack(scene, id, where) {
  const others = scene.elements.filter((e) => e.id !== id).map((e) => e.zIndex ?? 0);
  if (!others.length) return scene;
  const z = where === "front" ? Math.max(...others) + 1 : Math.min(...others) - 1;
  return updateElement(scene, id, { zIndex: z });
}

/** Keys move the selection by 1 mm, or 5 mm with Shift. Locked elements do not move. */
export function nudge(scene, id, key, shift = false) {
  const el = findElement(scene, id);
  if (!el || el.locked) return scene;
  const step = shift ? 5 : 1;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
  if (!d) return scene;
  return updateElement(scene, id, moveBox(el, d[0], d[1], scene));
}

// Undo and redo keep whole scenes. A page is small, so this is simple and cannot go wrong.
export const createHistory = (scene) => ({ past: [], present: scene, future: [], key: null, at: 0 });

/**
 * Record a change. Changes that share a `key` and arrive close together (typing, nudging a
 * number field) count as one step, so Undo does not go one letter at a time.
 */
export function commit(history, scene, { key = null, now = Date.now(), windowMs = 1200, limit = 100 } = {}) {
  if (scene === history.present) return history;
  if (key && history.key === key && now - history.at < windowMs) return { ...history, present: scene, future: [], at: now };
  return { past: [...history.past, history.present].slice(-limit), present: scene, future: [], key, at: now };
}
export const canUndo = (h) => h.past.length > 0;
export const canRedo = (h) => h.future.length > 0;
export const undo = (h) => (canUndo(h) ? { past: h.past.slice(0, -1), present: h.past.at(-1), future: [h.present, ...h.future], key: null, at: 0 } : h);
export const redo = (h) => (canRedo(h) ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), key: null, at: 0 } : h);

/** Which elements overlap the page edge margin? Used for a gentle warning, not a block. */
export function nearEdge(scene, el, marginMm = 8) {
  return el.x < marginMm || el.y < marginMm || el.x + el.w > scene.widthMm - marginMm || el.y + el.h > scene.heightMm - marginMm;
}

export const isSameScene = (a, b) => JSON.stringify(a) === JSON.stringify(b);

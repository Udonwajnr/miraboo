// Adding and copying things on a page. Pure functions, no screen, all in millimetres.
// Every new element carries every field the server fills in by default, so what the
// Studio holds is exactly what the server stores and "saved" never looks different.

export const FONTS = ["Nunito", "Fredoka", "Lora", "DM Sans"];
export const SWATCHES = ["#1E2B26", "#FFFFFF", "#2C9B76", "#FFCB57", "#F18B83", "#80B7E5", "#A997D5", "#FFF9E8"];

const round = (n) => Math.round(n * 100) / 100;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export const topZ = (scene) => Math.max(0, ...scene.elements.map((e) => e.zIndex ?? 0)) + 1;
export const bottomZ = (scene) => Math.min(0, ...scene.elements.map((e) => e.zIndex ?? 0)) - 1;

export function newId(scene, prefix) {
  const taken = new Set(scene.elements.map((e) => e.id));
  let n = scene.elements.length + 1;
  while (taken.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

const base = (scene, prefix, box, z) => ({ id: newId(scene, prefix), ...box, rotation: 0, zIndex: z, opacity: 1, locked: false });
const centred = (scene, w, h) => ({ x: round((scene.widthMm - w) / 2), y: round((scene.heightMm - h) / 2), w: round(w), h: round(h) });

export function makeText(scene) {
  const w = Math.min(120, scene.widthMm - 20);
  return { ...base(scene, "text", centred(scene, w, 30), topZ(scene)), type: "text", text: "Type your words here.", override: false, fontFamily: "Nunito", fontSizePt: 24, align: "left", bold: false, italic: false, lineHeight: 1.3, color: "#1E2B26" };
}

export function makeShape(scene, shape, fill = "#FFCB57") {
  const size = Math.min(60, scene.widthMm - 20);
  return { ...base(scene, shape === "ellipse" ? "circle" : "box", centred(scene, size, shape === "ellipse" ? size : size * 0.6), topZ(scene)), type: "shape", shape, fill, strokeWidthMm: 0 };
}

/** A picture box as wide as it can be without crowding the page, with the picture's own shape. */
export function makeImage(scene, asset) {
  const ratio = asset.width && asset.height ? asset.height / asset.width : 1;
  let w = Math.min(140, scene.widthMm - 20);
  let h = w * ratio;
  const room = scene.heightMm - 20;
  if (h > room) { h = room; w = h / ratio; }
  return { ...base(scene, "picture", centred(scene, w, h), topZ(scene)), type: "image", assetId: asset.id, fit: "cover" };
}

/** The picture behind everything, covering the whole page. */
export function makeBackgroundPicture(scene, assetId) {
  return { ...base(scene, "backdrop", { x: 0, y: 0, w: scene.widthMm, h: scene.heightMm }, bottomZ(scene)), type: "image", assetId, fit: "cover" };
}

export const addElement = (scene, el) => ({ ...scene, elements: [...scene.elements, el] });

/** A copy a little down and to the right of the original, in front of everything. */
export function duplicateElement(scene, id) {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) return { scene, id: null };
  const copy = { ...structuredClone(el), id: newId(scene, el.type === "vectorExercise" ? "exercise" : el.type), zIndex: topZ(scene), locked: false };
  delete copy.contentKey; // a copy is its own words, not a second link to the page's text
  copy.x = round(clamp(el.x + 6, 0, Math.max(0, scene.widthMm - el.w)));
  copy.y = round(clamp(el.y + 6, 0, Math.max(0, scene.heightMm - el.h)));
  if (copy.type === "text") copy.override = false;
  return { scene: addElement(scene, copy), id: copy.id };
}
// One-click page arrangements. They move the main picture and the text boxes and leave
// everything else (exercises, shapes the founder added) where it is.

const M = 12; // outer margin, mm
const GAP = 6;
const PANEL = "layout-panel";

export const LAYOUTS = [
  { key: "top", name: "Picture on top", hint: "Picture above, words below" },
  { key: "side", name: "Picture on the left", hint: "Picture left, words right" },
  { key: "full", name: "Full-page picture", hint: "Picture behind, words on a soft panel" },
];

const round = (n) => Math.round(n * 100) / 100;
const area = (e) => e.w * e.h;

/** Layouts only make sense for a page that has a picture or words and no code-drawn exercise. */
export function canLayout(scene) {
  const hasExercise = scene.elements.some((e) => e.type === "vectorExercise");
  const hasImage = scene.elements.some((e) => e.type === "image");
  const hasText = scene.elements.some((e) => e.type === "text" && !e.locked);
  return !hasExercise && hasImage && hasText;
}

function stack(texts, region) {
  const total = texts.reduce((sum, t) => sum + t.h, 0) + GAP * Math.max(0, texts.length - 1);
  const scale = total > region.h ? (region.h - GAP * Math.max(0, texts.length - 1)) / texts.reduce((s, t) => s + t.h, 0) : 1;
  let y = region.y;
  const placed = new Map();
  for (const t of texts) {
    const h = round(Math.max(6, t.h * scale));
    placed.set(t.id, { x: round(region.x), y: round(y), w: round(region.w), h });
    y += h + GAP;
  }
  return placed;
}

export function applyLayout(scene, key) {
  if (!canLayout(scene)) return scene;
  const W = scene.widthMm;
  const H = scene.heightMm;
  const images = scene.elements.filter((e) => e.type === "image" && !e.locked);
  const hero = [...images].sort((a, b) => area(b) - area(a))[0] ?? scene.elements.find((e) => e.type === "image");
  const texts = scene.elements.filter((e) => e.type === "text" && !e.locked).sort((a, b) => a.y - b.y || a.x - b.x);
  const rest = scene.elements.filter((e) => e.id !== PANEL);
  const maxZ = Math.max(0, ...rest.map((e) => e.zIndex ?? 0));
  // A soft box behind the words (the templates draw one) follows the words instead of staying behind.
  const inside = (t, b) => t.x + t.w / 2 >= b.x && t.x + t.w / 2 <= b.x + b.w && t.y + t.h / 2 >= b.y && t.y + t.h / 2 <= b.y + b.h;
  const backing = rest.find((e) => e.type === "shape" && e.shape === "rect" && !e.locked && texts.some((t) => inside(t, e)));
  let heroBox;
  let region;

  if (key === "top") {
    const h = round((H - 2 * M) * 0.58);
    heroBox = { x: M, y: M, w: W - 2 * M, h };
    region = { x: M, y: M + h + GAP, w: W - 2 * M, h: H - M - (M + h + GAP) };
  } else if (key === "side") {
    const w = round((W - 2 * M - GAP) * 0.5);
    heroBox = { x: M, y: M, w, h: H - 2 * M };
    region = { x: M + w + GAP, y: M, w: W - 2 * M - w - GAP, h: H - 2 * M };
  } else if (key === "full") {
    heroBox = { x: 0, y: 0, w: W, h: H };
    region = { x: M + 4, y: round(H * 0.66), w: W - 2 * (M + 4), h: round(H * 0.26) };
  } else {
    return scene;
  }

  const placed = stack(texts, region);
  const pad = 4;
  const padded = { x: round(Math.max(0, region.x - pad)), y: round(Math.max(0, region.y - pad)), w: round(Math.min(W, region.w + 2 * pad)), h: round(Math.min(H, region.h + 2 * pad)) };
  const heroZ = key === "full" ? Math.min(0, ...rest.map((e) => e.zIndex ?? 0)) - 1 : (hero.zIndex ?? 0);
  const elements = rest.map((e) => {
    if (e.id === hero.id) return { ...e, ...heroBox, zIndex: heroZ };
    if (placed.has(e.id)) return { ...e, ...placed.get(e.id), zIndex: key === "full" ? maxZ + 2 : e.zIndex };
    if (backing && e.id === backing.id) return { ...e, ...padded, zIndex: key === "full" ? maxZ + 1 : e.zIndex };
    return e;
  });
  if (key === "full" && !backing) {
    const panel = padded;
    elements.push({ id: PANEL, type: "shape", shape: "rect", fill: "#FFFFFF", strokeWidthMm: 0, ...panel, rotation: 0, zIndex: maxZ + 1, opacity: 0.85, locked: false });
  }
  return { ...scene, elements };
}
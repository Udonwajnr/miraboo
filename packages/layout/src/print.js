// Planning for the print-ready PDF. Pure functions: which pictures need enlarging, and by how much.

export const BLEED_MM = 3.175; // 0.125 inch, the usual printer request
export const PRINT_DPI = 300;
const MM_PER_INCH = 25.4;
const MAX_SCALE = 4; // enlarging more than this only makes a bigger blur
const MAX_PIXELS = 60_000_000;

/** Pixels per inch a picture has when drawn in a box of this size (the part shown by "cover" counts). */
export const dpiAt = (asset, box) => (Math.min(asset.width / box.w, asset.height / box.h) * MM_PER_INCH);

/** A picture that touches a page edge also fills the bleed beyond that edge, so its box grows. */
export function bleedBox(el, scene, bleedMm = BLEED_MM) {
  const edge = 0.5;
  const left = el.x <= edge;
  const top = el.y <= edge;
  const right = el.x + el.w >= scene.widthMm - edge;
  const bottom = el.y + el.h >= scene.heightMm - edge;
  const r = (n) => Math.round(n * 1000) / 1000;
  return {
    x: r(left ? el.x - bleedMm : el.x),
    y: r(top ? el.y - bleedMm : el.y),
    w: r(el.w + (left ? bleedMm : 0) + (right ? bleedMm : 0)),
    h: r(el.h + (top ? bleedMm : 0) + (bottom ? bleedMm : 0)),
  };
}

/**
 * For every picture used in the book: how much it must be enlarged to reach the target resolution
 * at the largest size it is drawn, and how sharp it really is. scale 1 means leave it alone.
 */
export function planResample({ pages, assetsById, bleedMm = BLEED_MM, targetDpi = PRINT_DPI }) {
  const plan = new Map();
  const walk = (els, scene) => els.forEach((e) => {
    if (e.type === "group") return walk(e.children, scene);
    if (e.type !== "image") return;
    const asset = assetsById.get(e.assetId);
    if (!asset?.width || !asset?.height) return;
    const box = bleedBox(e, scene, bleedMm);
    const dpi = dpiAt(asset, box);
    const need = Math.max(1, targetDpi / dpi);
    const row = plan.get(asset.id) ?? { assetId: asset.id, sourceDpi: Infinity, need: 1 };
    row.sourceDpi = Math.min(row.sourceDpi, dpi);
    row.need = Math.max(row.need, need);
    plan.set(asset.id, row);
  });
  for (const p of pages) if (p.scene) walk(p.scene.elements, p.scene);
  for (const row of plan.values()) {
    const asset = assetsById.get(row.assetId);
    const cap = Math.min(MAX_SCALE, Math.sqrt(MAX_PIXELS / (asset.width * asset.height)));
    row.scale = row.need <= 1.02 ? 1 : Math.min(row.need, Math.max(1, cap));
    row.sourceDpi = Math.round(row.sourceDpi);
    row.reachedDpi = Math.round(row.sourceDpi * row.scale);
    row.capped = row.need > row.scale + 0.01;
  }
  return plan;
}

/** Plain-language notes for the export record. Honest about what enlarging can and cannot do. */
export function resampleNotes(plan) {
  const rows = [...plan.values()];
  const enlarged = rows.filter((r) => r.scale > 1);
  if (!enlarged.length) return [];
  const lowest = Math.min(...enlarged.map((r) => r.sourceDpi));
  const notes = [`${enlarged.length} picture${enlarged.length === 1 ? " was" : "s were"} enlarged to reach 300 dpi. The lowest started at ${lowest} dpi.`];
  if (lowest < 150) notes.push("Enlarging makes the pixels smaller but adds no detail. Pictures that started under 150 dpi will look soft in print. Draw them at a larger size or replace them.");
  const capped = rows.filter((r) => r.capped);
  if (capped.length) notes.push(`${capped.length} picture${capped.length === 1 ? " is" : "s are"} still below 300 dpi because enlarging more than 4 times is not useful.`);
  return notes;
}
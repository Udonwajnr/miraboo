/**
 * A drawing is plain data in millimetres: { widthMm, heightMm, items, meta }.
 * Items: line, rect, circle, poly, polyline, text. The PDF renderer turns it into SVG; the
 * editor can draw the same items on a canvas. Keeping it as data means answers and puzzles
 * are checked by code, not eyeballed.
 */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n = (v) => Math.round(v * 1000) / 1000;
const PT_TO_MM = 25.4 / 72;

export const INK = "#1E2B26";
export const SOFT = "#9AA5A0";
export const GUIDE = "#C9D3CE";
export const GOOD = "#2C9B76";

export const line = (x1, y1, x2, y2, o = {}) => ({ t: "line", x1, y1, x2, y2, stroke: o.stroke ?? INK, sw: o.sw ?? 0.4, dash: o.dash });
export const rect = (x, y, w, h, o = {}) => ({ t: "rect", x, y, w, h, fill: o.fill, stroke: o.stroke, sw: o.sw ?? 0.4, r: o.r ?? 0 });
export const circle = (cx, cy, r, o = {}) => ({ t: "circle", cx, cy, r, fill: o.fill, stroke: o.stroke, sw: o.sw ?? 0.4, dash: o.dash });
export const poly = (points, o = {}) => ({ t: "poly", points, fill: o.fill, stroke: o.stroke, sw: o.sw ?? 0.4 });
export const polyline = (points, o = {}) => ({ t: "polyline", points, stroke: o.stroke ?? INK, sw: o.sw ?? 0.6, dash: o.dash });
export const text = (x, y, value, o = {}) => ({
  t: "text", x, y, text: String(value), sizePt: o.sizePt ?? 14, font: o.font ?? "Nunito, Arial, sans-serif", anchor: o.anchor ?? "middle",
  fill: o.fill ?? INK, stroke: o.stroke, sw: o.sw ?? 0.3, dash: o.dash, weight: o.weight ?? 600,
});

/** Move and scale every item of a drawing, to place a small drawing inside a bigger one. */
export function placeDrawing(drawing, dx, dy, scale = 1) {
  const px = ([x, y]) => [x * scale + dx, y * scale + dy];
  const items = drawing.items.map((it) => {
    switch (it.t) {
      case "line": return { ...it, x1: it.x1 * scale + dx, y1: it.y1 * scale + dy, x2: it.x2 * scale + dx, y2: it.y2 * scale + dy, sw: it.sw * scale, dash: it.dash?.map((d) => d * scale) };
      case "rect": return { ...it, x: it.x * scale + dx, y: it.y * scale + dy, w: it.w * scale, h: it.h * scale, sw: it.sw * scale, r: it.r * scale };
      case "circle": return { ...it, cx: it.cx * scale + dx, cy: it.cy * scale + dy, r: it.r * scale, sw: it.sw * scale, dash: it.dash?.map((d) => d * scale) };
      case "poly": case "polyline": return { ...it, points: it.points.map(px), sw: it.sw * scale, dash: it.dash?.map((d) => d * scale) };
      case "text": return { ...it, x: it.x * scale + dx, y: it.y * scale + dy, sizePt: it.sizePt * scale, sw: it.sw * scale, dash: it.dash?.map((d) => d * scale) };
      default: return it;
    }
  });
  return items;
}

const dashAttr = (d) => (d?.length ? ` stroke-dasharray="${d.map(n).join(" ")}"` : "");
const paint = (it) => `fill="${it.fill ?? "none"}"${it.stroke ? ` stroke="${it.stroke}" stroke-width="${n(it.sw)}"` : ""}`;

export function drawingToSvg(drawing) {
  const body = drawing.items
    .map((it) => {
      switch (it.t) {
        case "line": return `<line x1="${n(it.x1)}" y1="${n(it.y1)}" x2="${n(it.x2)}" y2="${n(it.y2)}" stroke="${it.stroke}" stroke-width="${n(it.sw)}" stroke-linecap="round"${dashAttr(it.dash)}/>`;
        case "rect": return `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" rx="${n(it.r)}" ${paint(it)}/>`;
        case "circle": return `<circle cx="${n(it.cx)}" cy="${n(it.cy)}" r="${n(it.r)}" ${paint(it)}${dashAttr(it.dash)}/>`;
        case "poly": return `<polygon points="${it.points.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" stroke-linejoin="round" ${paint(it)}/>`;
        case "polyline": return `<polyline points="${it.points.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" fill="none" stroke="${it.stroke}" stroke-width="${n(it.sw)}" stroke-linecap="round" stroke-linejoin="round"${dashAttr(it.dash)}/>`;
        case "text": {
          const size = n(it.sizePt * PT_TO_MM);
          const ink = it.stroke ? `fill="${it.fill ?? "none"}" stroke="${it.stroke}" stroke-width="${n(it.sw)}"${dashAttr(it.dash)}` : `fill="${it.fill}"`;
          return `<text x="${n(it.x)}" y="${n(it.y)}" font-size="${size}" font-family="${esc(it.font)}" font-weight="${it.weight}" text-anchor="${it.anchor}" ${ink}>${esc(it.text)}</text>`;
        }
        default: return "";
      }
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(drawing.widthMm)} ${n(drawing.heightMm)}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
}

/** Bounding box of the shapes (text is approximated). Used to prove everything stays on the page. */
export function drawingBounds(drawing) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  for (const it of drawing.items) {
    if (it.t === "line") { add(it.x1, it.y1); add(it.x2, it.y2); }
    else if (it.t === "rect") { add(it.x, it.y); add(it.x + it.w, it.y + it.h); }
    else if (it.t === "circle") { add(it.cx - it.r, it.cy - it.r); add(it.cx + it.r, it.cy + it.r); }
    else if (it.t === "poly" || it.t === "polyline") it.points.forEach(([x, y]) => add(x, y));
    else if (it.t === "text") add(it.x, it.y);
  }
  return { minX, minY, maxX, maxY };
}

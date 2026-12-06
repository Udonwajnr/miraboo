import { poly, circle, rect } from "./drawing.js";

export const SHAPES = ["star", "heart", "circle", "square", "triangle"];
const COLORS = { star: "#FFCB57", heart: "#F18B83", circle: "#80B7E5", square: "#A997D5", triangle: "#2C9B76" };

/** One small countable object centred on (cx, cy), fitting inside a square of side `size`. */
export function shapeAt(kind, cx, cy, size) {
  const r = size / 2;
  const style = { fill: COLORS[kind], stroke: "#1E2B26", sw: 0.4 };
  switch (kind) {
    case "star": {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? r : r * 0.45;
        pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
      }
      return poly(pts, style);
    }
    case "heart": {
      const pts = [];
      for (let i = 0; i < 40; i++) {
        const t = (i / 40) * Math.PI * 2;
        const x = 16 * Math.sin(t) ** 3;
        const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        pts.push([cx + (x / 17) * r, cy + (y / 17) * r]);
      }
      return poly(pts, style);
    }
    case "square": return rect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7, { ...style, r: size * 0.12 });
    case "triangle": return poly([[cx, cy - r], [cx + r, cy + r * 0.85], [cx - r, cy + r * 0.85]], style);
    default: return circle(cx, cy, r * 0.9, style);
  }
}

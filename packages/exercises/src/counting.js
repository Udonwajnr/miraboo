import { circle, text, GOOD } from "./drawing.js";
import { shapeAt } from "./shapes.js";
import { rng, shuffle } from "./rng.js";

const FONT = "Nunito, Arial, sans-serif";
const OBJECT_MM = 9;
const STEP_MM = 13;

/** Number choices for one row: the right answer plus two other numbers, in a repeatable shuffled order. */
export function countingChoices({ n, max, seed, row }) {
  const random = rng(`${seed}:choices:${row}`);
  const others = shuffle(Array.from({ length: max }, (_, i) => i + 1).filter((v) => v !== n), random).slice(0, 2);
  return shuffle([n, ...others], random);
}

/** Count the shapes, then circle the right number. Each row: shapes on the left, three numbers on the right. */
export function drawCounting({ widthMm, heightMm, seed, payload, showAnswers = false }) {
  const rows = payload.rows ?? [];
  const max = payload.max ?? 10;
  const items = [];
  const rowH = heightMm / Math.max(1, rows.length);
  rows.forEach((r, i) => {
    const cy = i * rowH + rowH / 2;
    const cols = Math.min(5, r.n);
    const lines = Math.ceil(r.n / 5);
    const gridW = (cols - 1) * STEP_MM;
    const gridH = (lines - 1) * STEP_MM;
    const leftW = widthMm * 0.58;
    for (let k = 0; k < r.n; k++) {
      const col = k % 5;
      const lineNo = Math.floor(k / 5);
      items.push(shapeAt(r.shape, leftW / 2 - gridW / 2 + col * STEP_MM, cy - gridH / 2 + lineNo * STEP_MM, OBJECT_MM));
    }
    const choices = countingChoices({ n: r.n, max, seed, row: i });
    choices.forEach((value, k) => {
      const cx = widthMm * 0.66 + k * ((widthMm * 0.34) / 3) + 6;
      const right = showAnswers && value === r.n;
      items.push(circle(cx, cy, 8, { stroke: right ? GOOD : "#9AA5A0", sw: right ? 1.1 : 0.5, fill: right ? "#DDF3EA" : undefined }));
      items.push(text(cx, cy + 3.2, value, { sizePt: 22, font: FONT, weight: 700 }));
    });
  });
  return { widthMm, heightMm, items, meta: {} };
}

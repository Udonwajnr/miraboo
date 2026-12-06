import { circle, line, text, GOOD } from "./drawing.js";
import { rng, shuffle } from "./rng.js";

const FONT = "Nunito, Arial, sans-serif";

/** Order for the right-hand column. For two or more pairs, no pair ends up level with its partner. */
export function matchingOrder(count, seed) {
  const random = rng(`${seed}:matching`);
  const base = Array.from({ length: count }, (_, i) => i);
  if (count < 2) return base;
  for (let tries = 0; tries < 50; tries++) {
    const order = shuffle(base, random);
    if (order.every((v, i) => v !== i)) return order;
  }
  return base.map((_, i) => (i + 1) % count); // a plain rotation always works
}

/** Draw a line from each left item to its partner on the right. */
export function drawMatching({ widthMm, heightMm, seed, payload, showAnswers = false }) {
  const pairs = payload.pairs ?? [];
  const order = matchingOrder(pairs.length, seed); // order[row] = index of the pair shown on the right at that row
  const items = [];
  const rowH = heightMm / Math.max(1, pairs.length);
  const xl = widthMm * 0.28;
  const xr = widthMm * 0.72;
  const yOf = (row) => row * rowH + rowH / 2;
  pairs.forEach(([left], i) => {
    items.push(text(widthMm * 0.12, yOf(i) + 6, left, { sizePt: 44, font: FONT, weight: 700 }));
    items.push(circle(xl, yOf(i), 2.2, { fill: "#1E2B26" }));
  });
  order.forEach((pairIndex, row) => {
    items.push(circle(xr, yOf(row), 2.2, { fill: "#1E2B26" }));
    items.push(text(widthMm * 0.88, yOf(row) + 6, pairs[pairIndex][1], { sizePt: 44, font: FONT, weight: 700 }));
  });
  if (showAnswers) {
    order.forEach((pairIndex, row) => items.push(line(xl, yOf(pairIndex), xr, yOf(row), { stroke: GOOD, sw: 1 })));
  }
  return { widthMm, heightMm, items, meta: { order } };
}

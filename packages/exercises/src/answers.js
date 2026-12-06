import { text, line, placeDrawing, GUIDE } from "./drawing.js";
import { drawMaze } from "./maze.js";

const FONT = "Nunito, Arial, sans-serif";

/**
 * Answer key page. Counting and matching answers are lines of text; each maze is drawn small
 * with its route marked. All of it is computed from the same seeds as the exercise pages,
 * so a key can never disagree with its puzzle.
 */
export function drawAnswerKey({ widthMm, heightMm, payload }) {
  const entries = payload.entries ?? [];
  const items = [];
  const textEntries = entries.filter((x) => x.kind !== "maze");
  const colW = (widthMm - 8) / 2;
  const lineH = 9;
  const perCol = Math.max(1, Math.floor((heightMm - 4) / lineH));
  const textRows = Math.ceil(textEntries.length / 2);
  let overflow = textRows > perCol;
  textEntries.forEach((e, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    if (row >= perCol) return;
    const x = col * (colW + 8);
    const y = 6 + row * lineH;
    items.push(text(x, y, `Page ${e.pageNo}`, { sizePt: 11, anchor: "start", weight: 800, font: FONT }));
    const body = e.kind === "counting" ? `Count: ${e.answers.join(", ")}` : `Match: ${e.pairs.map(([a, b]) => `${a}-${b}`).join(", ")}`;
    items.push(text(x + 20, y, body, { sizePt: 11, anchor: "start", font: FONT }));
    items.push(line(x, y + 2.2, x + colW, y + 2.2, { stroke: GUIDE, sw: 0.25 }));
  });
  const y = 6 + textRows * lineH;

  const mazes = entries.filter((x) => x.kind === "maze");
  const cellW = colW;
  const cellH = 64;
  let top = y + 4;
  mazes.forEach((m, i) => {
    const col = i % 2;
    if (col === 0 && i > 0) top += cellH + 10;
    if (top + cellH + 3 > heightMm) { overflow = true; return; }
    const x = col * (cellW + 8);
    items.push(text(x, top, `Page ${m.pageNo}: maze`, { sizePt: 11, anchor: "start", weight: 800, font: FONT }));
    const small = drawMaze({ widthMm: cellW, heightMm: cellH, seed: m.seed, payload: { cols: m.cols, rows: m.rows }, showAnswers: true, labels: false });
    items.push(...placeDrawing(small, x, top + 3, 1));
  });
  return { widthMm, heightMm, items, meta: { entries: entries.length, overflow } };
}

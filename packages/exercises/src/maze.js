import { line, polyline, text, GOOD } from "./drawing.js";
import { rng, shuffle } from "./rng.js";

const DIRS = [
  { name: "N", dx: 0, dy: -1, opposite: "S" },
  { name: "E", dx: 1, dy: 0, opposite: "W" },
  { name: "S", dx: 0, dy: 1, opposite: "N" },
  { name: "W", dx: -1, dy: 0, opposite: "E" },
];

/** A perfect maze (one route between any two cells) made by depth-first carving from a seed. */
export function generateMaze({ cols, rows, seed }) {
  const random = rng(`${seed}:maze:${cols}x${rows}`);
  const open = Array.from({ length: rows }, () => Array.from({ length: cols }, () => new Set()));
  const seen = Array.from({ length: rows }, () => Array.from({ length: cols }, () => false));
  const stack = [[0, 0]];
  seen[0][0] = true;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const next = shuffle(DIRS, random).find((d) => {
      const nx = x + d.dx;
      const ny = y + d.dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny][nx];
    });
    if (!next) { stack.pop(); continue; }
    const nx = x + next.dx;
    const ny = y + next.dy;
    open[y][x].add(next.name);
    open[ny][nx].add(next.opposite);
    seen[ny][nx] = true;
    stack.push([nx, ny]);
  }
  return { cols, rows, open };
}

/** Breadth-first search from the entrance (top left) to the exit (bottom right). Returns cells in order, or null. */
export function solveMaze(maze) {
  const { cols, rows, open } = maze;
  const prev = new Map();
  const key = (x, y) => y * cols + x;
  const queue = [[0, 0]];
  prev.set(key(0, 0), null);
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === cols - 1 && y === rows - 1) {
      const path = [];
      for (let cur = key(x, y); cur != null; cur = prev.get(cur)) path.push([cur % cols, Math.floor(cur / cols)]);
      return path.reverse();
    }
    for (const d of DIRS) {
      if (!open[y][x].has(d.name)) continue;
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (!prev.has(key(nx, ny))) { prev.set(key(nx, ny), key(x, y)); queue.push([nx, ny]); }
    }
  }
  return null;
}

export function drawMaze({ widthMm, heightMm, seed, payload, showAnswers = false, labels = true }) {
  const cols = payload.cols ?? 8;
  const rows = payload.rows ?? 9;
  const maze = generateMaze({ cols, rows, seed });
  const margin = labels ? 7 : 1.5;
  const cell = Math.min((widthMm - margin * 2) / cols, (heightMm - margin * 2) / rows);
  const ox = (widthMm - cell * cols) / 2;
  const oy = (heightMm - cell * rows) / 2;
  const items = [];
  const sw = Math.max(0.4, Math.min(1.1, cell * 0.08));
  const wall = (x1, y1, x2, y2) => items.push(line(ox + x1 * cell, oy + y1 * cell, ox + x2 * cell, oy + y2 * cell, { sw }));
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const o = maze.open[y][x];
      if (!o.has("S") && !(y === rows - 1 && x === cols - 1)) wall(x, y + 1, x + 1, y + 1);
      if (!o.has("E")) wall(x + 1, y, x + 1, y + 1);
      if (y === 0 && !(x === 0)) wall(x, 0, x + 1, 0);
      if (x === 0) wall(0, y, 0, y + 1);
    }
  }
  if (labels) {
    items.push(text(ox + cell / 2, oy - 2, "START", { sizePt: 9, weight: 700 }));
    items.push(text(ox + cols * cell - cell / 2, oy + rows * cell + 4.5, "FINISH", { sizePt: 9, weight: 700 }));
  }
  const path = solveMaze(maze);
  if (showAnswers && path) {
    const pts = path.map(([x, y]) => [ox + (x + 0.5) * cell, oy + (y + 0.5) * cell]);
    pts.unshift([pts[0][0], oy - cell * 0.2]);
    pts.push([pts.at(-1)[0], oy + rows * cell + cell * 0.2]);
    items.push(polyline(pts, { stroke: GOOD, sw: Math.max(0.8, cell * 0.2) }));
  }
  return { widthMm, heightMm, items, meta: { cols, rows, cell, solvable: Boolean(path), pathLength: path?.length ?? 0 } };
}

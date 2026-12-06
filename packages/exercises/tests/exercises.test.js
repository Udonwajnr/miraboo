import { test } from "node:test";
import assert from "node:assert/strict";
import { drawExercise, exerciseSvg, checkExercise, generateMaze, solveMaze, matchingOrder, countingChoices, planExercises, drawingBounds, ALPHABET } from "../src/index.js";

const BOX = { widthMm: 180, heightMm: 200 };
const SAMPLES = {
  tracing: { letter: "C" },
  counting: { rows: [{ n: 1, shape: "star" }, { n: 4, shape: "heart" }, { n: 7, shape: "square" }, { n: 10, shape: "triangle" }], max: 10 },
  matching: { pairs: [["A", "a"], ["B", "b"], ["C", "c"], ["D", "d"], ["E", "e"]] },
  maze: { cols: 9, rows: 10 },
};

test("every exercise draws the same thing for the same seed, and something different for another", () => {
  for (const [exerciseKind, payload] of Object.entries(SAMPLES)) {
    const a = exerciseSvg({ exerciseKind, seed: "s1", payload, ...BOX });
    assert.equal(a, exerciseSvg({ exerciseKind, seed: "s1", payload, ...BOX }), `${exerciseKind} repeats`);
    assert.match(a, /^<svg /);
  }
  assert.notEqual(exerciseSvg({ exerciseKind: "maze", seed: "s1", payload: SAMPLES.maze, ...BOX }), exerciseSvg({ exerciseKind: "maze", seed: "s2", payload: SAMPLES.maze, ...BOX }));
});

test("everything stays inside its box and every sample passes its own checks", () => {
  for (const [exerciseKind, payload] of Object.entries(SAMPLES)) {
    for (const showAnswers of [false, true]) {
      const d = drawExercise({ exerciseKind, seed: "s1", payload, ...BOX, showAnswers });
      const b = drawingBounds(d);
      assert.ok(b.minX >= -0.5 && b.minY >= -0.5 && b.maxX <= BOX.widthMm + 0.5 && b.maxY <= BOX.heightMm + 0.5, `${exerciseKind} fits (answers ${showAnswers})`);
    }
    assert.deepEqual(checkExercise({ exerciseKind, seed: "s1", payload, ...BOX }), [], exerciseKind);
  }
});

test("mazes are solvable for many seeds and sizes, and the route is a real walk through open doors", () => {
  for (let seed = 0; seed < 60; seed++) {
    for (const [cols, rows] of [[5, 5], [6, 7], [9, 10], [12, 13]]) {
      const maze = generateMaze({ cols, rows, seed: `seed${seed}` });
      const path = solveMaze(maze);
      assert.ok(path, `maze ${cols}x${rows} seed ${seed} has a route`);
      assert.deepEqual(path[0], [0, 0]);
      assert.deepEqual(path.at(-1), [cols - 1, rows - 1]);
      for (let i = 1; i < path.length; i++) {
        const [x0, y0] = path[i - 1];
        const [x1, y1] = path[i];
        const dir = x1 > x0 ? "E" : x1 < x0 ? "W" : y1 > y0 ? "S" : "N";
        assert.ok(maze.open[y0][x0].has(dir), "each step goes through an open side");
        assert.equal(Math.abs(x1 - x0) + Math.abs(y1 - y0), 1);
      }
    }
  }
});

test("a maze answer draws a route; without answers it does not", () => {
  const plain = drawExercise({ exerciseKind: "maze", seed: "x", payload: SAMPLES.maze, ...BOX });
  const solved = drawExercise({ exerciseKind: "maze", seed: "x", payload: SAMPLES.maze, ...BOX, showAnswers: true });
  assert.equal(plain.items.filter((i) => i.t === "polyline").length, 0);
  assert.equal(solved.items.filter((i) => i.t === "polyline").length, 1);
});

test("matching never lines a pair up with its partner, for any count and seed", () => {
  for (let count = 2; count <= 8; count++) {
    for (let seed = 0; seed < 40; seed++) {
      assert.ok(matchingOrder(count, `s${seed}`).every((v, i) => v !== i), `${count} pairs, seed ${seed}`);
      assert.deepEqual([...matchingOrder(count, `s${seed}`)].sort((a, b) => a - b), Array.from({ length: count }, (_, i) => i), "it is a permutation");
    }
  }
});

test("counting offers three different numbers, one of them right, and draws exactly n objects per row", () => {
  for (let n = 1; n <= 10; n++) {
    const c = countingChoices({ n, max: 10, seed: "s", row: 0 });
    assert.equal(c.length, 3);
    assert.equal(new Set(c).size, 3);
    assert.ok(c.includes(n));
  }
  const d = drawExercise({ exerciseKind: "counting", seed: "s", payload: { rows: [{ n: 6, shape: "circle" }], max: 10 }, ...BOX });
  assert.equal(d.items.filter((i) => i.t === "circle" && i.fill && i.fill !== "#DDF3EA" && i.r > 3 && i.r < 5).length, 6, "six objects");
});

test("tracing draws the named letter in capitals and small letters, with writing lines", () => {
  const d = drawExercise({ exerciseKind: "tracing", seed: "s", payload: { letter: "q" }, ...BOX });
  const glyphs = d.items.filter((i) => i.t === "text" && i.dash).map((i) => i.text);
  assert.ok(glyphs.includes("Q") && glyphs.includes("q") && glyphs.includes("Qq"));
  assert.ok(d.items.filter((i) => i.t === "line").length >= 12, "guide lines for every row");
  assert.ok(d.items.some((i) => i.t === "text" && i.text === "Q is for queen"));
});

test("a broken exercise is caught: unsolvable bounds, impossible counting, unknown kind", () => {
  assert.match(checkExercise({ exerciseKind: "counting", seed: "s", payload: { rows: [{ n: 12, shape: "star" }], max: 10 }, ...BOX }).join(" "), /outside 1 to 10/);
  assert.match(checkExercise({ exerciseKind: "wordSearch", seed: "s", payload: {}, ...BOX }).join(" "), /no drawing code/i);
  assert.match(checkExercise({ exerciseKind: "maze", seed: "s", payload: { cols: 9, rows: 10 }, widthMm: 10, heightMm: 10 }).join(" "), /too small/);
});

const page = (order, type, content = {}) => ({ pageId: `p${String(order).padStart(2, "0")}`, order, type, content });
const BOOK = [
  page(1, "FRONT_COVER"), page(2, "TRACING"), page(3, "TRACING"), page(4, "COUNTING"), page(5, "MATCHING"), page(6, "ACTIVITY"),
  page(7, "TRACING", { title: "Letter Q" }), page(8, "ANSWER_KEY"), page(9, "BACK_COVER"),
];

test("planning walks the alphabet in order, honours a letter the page names, and is repeatable", () => {
  const plan = planExercises({ pages: BOOK, brief: { ageMax: 5 }, bookId: "b1" });
  assert.deepEqual(["p02", "p03", "p07"].map((id) => plan.get(id).payload.letter), ["A", "B", "Q"]);
  assert.equal(plan.get("p02").instruction, "Trace the letter A, then write it yourself. A is for apple.");
  assert.deepEqual([...planExercises({ pages: BOOK, brief: { ageMax: 5 }, bookId: "b1" })], [...plan], "same input, same plan");
  assert.ok(!plan.has("p01") && !plan.has("p09"), "covers get no exercise");
});

test("young children get smaller numbers and smaller mazes", () => {
  const young = planExercises({ pages: BOOK, brief: { ageMax: 4 }, bookId: "b1" });
  const older = planExercises({ pages: BOOK, brief: { ageMax: 7 }, bookId: "b1" });
  assert.ok(young.get("p04").payload.rows.every((r) => r.n <= 5));
  assert.equal(young.get("p04").payload.rows.length, 4);
  assert.ok(young.get("p06").payload.cols < older.get("p06").payload.cols);
});

test("the answer key holds exactly the answers of the pages before it, and matches what those pages draw", () => {
  const plan = planExercises({ pages: BOOK, brief: { ageMax: 7 }, bookId: "b1" });
  const entries = plan.get("p08").payload.entries;
  assert.deepEqual(entries.map((e) => [e.pageNo, e.kind]), [[4, "counting"], [5, "matching"], [6, "maze"]]);
  assert.deepEqual(entries[0].answers, plan.get("p04").payload.rows.map((r) => r.n));
  assert.deepEqual(entries[1].pairs, plan.get("p05").payload.pairs);
  assert.equal(entries[2].seed, plan.get("p06").seed, "the key draws the same maze the page shows");
  const key = drawExercise({ exerciseKind: "answerKey", seed: "k", payload: { entries }, ...BOX });
  assert.ok(key.items.some((i) => i.t === "text" && /Count:/.test(i.text)));
  assert.equal(key.items.filter((i) => i.t === "polyline").length, 1, "the maze route is marked");
  assert.equal(key.meta.overflow, false);
});

test("several answer key pages share the answers without losing or repeating any", () => {
  const pages = [page(1, "COUNTING"), page(2, "COUNTING"), page(3, "COUNTING"), page(4, "MATCHING"), page(5, "ANSWER_KEY"), page(6, "ANSWER_KEY")];
  const plan = planExercises({ pages, brief: { ageMax: 7 }, bookId: "b" });
  const all = [...plan.get("p05").payload.entries, ...plan.get("p06").payload.entries];
  assert.deepEqual(all.map((e) => e.pageNo), [1, 2, 3, 4]);
});

test("too many answers for one page is reported, not silently cut off", () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ pageNo: i + 1, kind: "counting", answers: [1, 2, 3, 4], seed: "s" }));
  assert.match(checkExercise({ exerciseKind: "answerKey", seed: "k", payload: { entries }, ...BOX }).join(" "), /more answers than fit/);
});

test("the alphabet is 26 letters and wraps after Z", () => {
  assert.equal(ALPHABET.length, 26);
  const pages = Array.from({ length: 28 }, (_, i) => page(i + 1, "TRACING"));
  const plan = planExercises({ pages, brief: { ageMax: 5 }, bookId: "b" });
  assert.equal(plan.get("p27").payload.letter, "A");
});

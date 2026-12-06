import { drawTracing } from "./tracing.js";
import { drawCounting, countingChoices } from "./counting.js";
import { drawMatching, matchingOrder } from "./matching.js";
import { drawMaze, generateMaze, solveMaze } from "./maze.js";
import { drawAnswerKey } from "./answers.js";
import { drawingBounds, drawingToSvg } from "./drawing.js";

export { drawingToSvg, drawingBounds, placeDrawing } from "./drawing.js";
export { generateMaze, solveMaze, matchingOrder, countingChoices };
export { planExercises, EXERCISE_PAGE_TYPES } from "./plan.js";
export { ALPHABET, ALPHABET_WORDS } from "./tracing.js";
export { rng, shuffle } from "./rng.js";

const DRAWERS = { tracing: drawTracing, counting: drawCounting, matching: drawMatching, maze: drawMaze, answerKey: drawAnswerKey };
export const SUPPORTED_EXERCISES = Object.keys(DRAWERS);

/** Draw one exercise into a box of the given size, in millimetres. Same input, same drawing. */
export function drawExercise({ exerciseKind, seed, payload, widthMm, heightMm, showAnswers = false }) {
  const draw = DRAWERS[exerciseKind];
  if (!draw) throw new Error(`No drawing code for "${exerciseKind}" exercises yet.`);
  return draw({ widthMm, heightMm, seed, payload: payload ?? {}, showAnswers });
}

export const exerciseSvg = (args) => drawingToSvg(drawExercise(args));

/**
 * Prove an exercise is sound. Returns plain-language problems (empty means fine):
 * the maze can be solved, counting answers are on offer, matching never lines up, nothing leaves its box.
 */
export function checkExercise({ exerciseKind, seed, payload, widthMm, heightMm }) {
  const problems = [];
  if (!DRAWERS[exerciseKind]) return [`There is no drawing code for "${exerciseKind}" exercises.`];
  let drawing;
  try {
    drawing = drawExercise({ exerciseKind, seed, payload, widthMm, heightMm, showAnswers: true });
  } catch (err) {
    return [`The ${exerciseKind} exercise could not be drawn: ${err.message}`];
  }
  const b = drawingBounds(drawing);
  const tol = 0.5;
  if (b.minX < -tol || b.minY < -tol || b.maxX > widthMm + tol || b.maxY > heightMm + tol) problems.push("Part of the exercise falls outside its box.");

  if (exerciseKind === "maze") {
    if (!drawing.meta.solvable) problems.push("The maze has no route from start to finish.");
    if (drawing.meta.cell < 4) problems.push("The box is too small for this maze: the corridors would be narrower than 4 mm.");
  } else if (exerciseKind === "counting") {
    for (const [i, row] of (payload.rows ?? []).entries()) {
      if (!countingChoices({ n: row.n, max: payload.max, seed, row: i }).includes(row.n)) problems.push(`Row ${i + 1} does not offer the right number.`);
      if (row.n < 1 || row.n > payload.max) problems.push(`Row ${i + 1} counts ${row.n}, outside 1 to ${payload.max}.`);
    }
  } else if (exerciseKind === "matching") {
    const count = (payload.pairs ?? []).length;
    if (count >= 2 && matchingOrder(count, seed).some((v, i) => v === i)) problems.push("A matching pair is level with its partner.");
  } else if (exerciseKind === "answerKey" && drawing.meta.overflow) {
    problems.push("The answer key has more answers than fit on its page.");
  }
  return problems;
}

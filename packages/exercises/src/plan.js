import { rng, shuffle } from "./rng.js";
import { ALPHABET, ALPHABET_WORDS } from "./tracing.js";
import { SHAPES } from "./shapes.js";

export const EXERCISE_PAGE_TYPES = ["TRACING", "COUNTING", "MATCHING", "ACTIVITY", "PUZZLE", "ANSWER_KEY"];
const KIND = { TRACING: "tracing", COUNTING: "counting", MATCHING: "matching", ACTIVITY: "maze", PUZZLE: "maze", ANSWER_KEY: "answerKey" };

const textOf = (page) => [page.content?.intent, page.content?.title, page.content?.instructions, page.content?.text, ...(page.content?.items ?? [])].filter(Boolean).join(" ");

/** A letter the page itself names ("Letter C", or an item that is a single letter), else the next one in A to Z order. */
function letterFor(page, n) {
  const named = textOf(page).match(/\bletter\s+([A-Za-z])\b/i)?.[1] ?? (page.content?.items ?? []).find((i) => /^[A-Za-z]$/.test(String(i).trim()))?.trim();
  return (named ?? ALPHABET[n % ALPHABET.length]).toUpperCase();
}

/**
 * Decide, for every exercise page, what it contains. This is the only place exercise content is
 * chosen, and it never asks an AI: letters, numbers, pairs and mazes come from the page order,
 * the child's age and a seed, so answers are always right and a re-run gives the same pages.
 * Returns Map(pageId -> { exerciseKind, seed, payload, instruction }).
 */
export function planExercises({ pages, brief, bookId }) {
  const young = (brief.ageMax ?? 6) <= 4;
  const plan = new Map();
  const seen = { TRACING: 0, COUNTING: 0, MATCHING: 0, MAZE: 0 };
  const answerable = [];

  for (const page of pages) {
    if (!EXERCISE_PAGE_TYPES.includes(page.type) || page.type === "ANSWER_KEY") continue;
    const seed = `${bookId}:${page.pageId}`;
    const random = rng(seed);
    if (page.type === "TRACING") {
      const letter = letterFor(page, seen.TRACING++);
      plan.set(page.pageId, { exerciseKind: "tracing", seed, payload: { letter }, instruction: `Trace the letter ${letter}, then write it yourself. ${letter} is for ${ALPHABET_WORDS[letter]}.` });
    } else if (page.type === "COUNTING") {
      seen.COUNTING++;
      const max = young ? 5 : 10;
      const numbers = shuffle(Array.from({ length: max }, (_, i) => i + 1), random).slice(0, 4);
      const shapes = shuffle(SHAPES, random);
      const rows = numbers.map((n, i) => ({ n, shape: shapes[i % shapes.length] }));
      plan.set(page.pageId, { exerciseKind: "counting", seed, payload: { rows, max }, instruction: "Count the shapes in each row. Circle the right number." });
      answerable.push({ pageNo: page.order, kind: "counting", answers: rows.map((r) => r.n), seed });
    } else if (page.type === "MATCHING") {
      const start = (seen.MATCHING++ * 5) % ALPHABET.length;
      const pairs = Array.from({ length: 5 }, (_, i) => {
        const l = ALPHABET[(start + i) % ALPHABET.length];
        return [l, l.toLowerCase()];
      });
      plan.set(page.pageId, { exerciseKind: "matching", seed, payload: { pairs }, instruction: "Draw a line from each capital letter to its small letter." });
      answerable.push({ pageNo: page.order, kind: "matching", pairs, seed });
    } else {
      seen.MAZE++;
      const size = young ? { cols: 6, rows: 7 } : { cols: 9, rows: 10 };
      plan.set(page.pageId, { exerciseKind: "maze", seed, payload: size, instruction: "Find the way from START to FINISH. Use a pencil or your finger." });
      answerable.push({ pageNo: page.order, kind: "maze", ...size, seed });
    }
  }

  // Answer key pages share the answers, in page order, split evenly. Entries are never invented here.
  const keys = pages.filter((p) => p.type === "ANSWER_KEY");
  const per = Math.ceil(answerable.length / Math.max(1, keys.length));
  keys.forEach((page, i) => {
    plan.set(page.pageId, { exerciseKind: "answerKey", seed: `${bookId}:${page.pageId}`, payload: { entries: answerable.slice(i * per, (i + 1) * per) }, instruction: "" });
  });
  return plan;
}

export { KIND as EXERCISE_KIND_BY_PAGE_TYPE };

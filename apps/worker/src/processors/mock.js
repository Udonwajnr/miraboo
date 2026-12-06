import { PIPELINE } from "../orchestrator/orchestrator.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Demo-mode stage handlers. Each one pretends to work for a moment and records progress.
 * Phase B replaces these one by one with the real planner, writer, artist, composer and
 * renderer. They make zero provider calls and cost nothing.
 */
export function createMockHandlers({ delayMs = 150 } = {}) {
  const handlers = {};
  for (const stage of PIPELINE) {
    handlers[stage] = async ({ book, step }) => {
      await sleep(delayMs);
      return { mock: true, stage, bookId: book.id, attempt: step.attempts };
    };
  }
  return handlers;
}

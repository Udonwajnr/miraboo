import { createMockAdapter } from "./mock.js";
import { createGeminiAdapter } from "./gemini.js";

export * from "./contract.js";
export * from "./pricing.js";
export * from "./planning.js";
export { cleanLineArt } from "./lineart.js";
export { createMockAdapter } from "./mock.js";
export { createGeminiAdapter, mapProviderError, inputHash } from "./gemini.js";
export { createLedger } from "./ledger.js";
export { PROMPTS } from "./prompts.js";

/** Demo mode gives the mock adapter; live mode gives Gemini (text only until Phase B2). */
export function createAdapter(env) {
  if (env.AI_MODE === "demo") return createMockAdapter();
  return createGeminiAdapter({
    apiKey: env.GEMINI_API_KEY,
    textModel: env.TEXT_MODEL,
    imageModel: env.GEMINI_IMAGE_MODEL,
  });
}

/**
 * Cost maths with explicit units.
 *   textUsdPerMillionTokens  dollars per one million tokens (input and output combined estimate)
 *   imageUsdPerImage         dollars per output image
 * These come from your own verified price table (AI_TEXT_COST_USD, AI_IMAGE_COST_USD).
 * Estimates are not quotes; retries, hosting and labour are extra.
 *
 * Money is carried as integer micro-dollars (1 USD = 1,000,000) so sums never drift.
 */
export const usdToMicros = (usd) => Math.round(Number(usd) * 1_000_000);
export const microsToUsd = (micros) => Number(micros) / 1_000_000;

export function estimateCostMicros({ textTokens = 0, images = 0 }, rates) {
  if (!rates || rates.textUsdPerMillionTokens === undefined || rates.imageUsdPerImage === undefined) {
    throw new Error("Rates are required: { textUsdPerMillionTokens, imageUsdPerImage }");
  }
  const text = (textTokens / 1_000_000) * rates.textUsdPerMillionTokens;
  const imageCost = images * rates.imageUsdPerImage;
  return usdToMicros(text + imageCost);
}

/** Demo mode makes zero provider calls, so it always costs zero. */
export function ratesFromEnv(env) {
  if (env.AI_MODE === "demo") return { textUsdPerMillionTokens: 0, imageUsdPerImage: 0 };
  return {
    textUsdPerMillionTokens: env.AI_TEXT_COST_USD,
    imageUsdPerImage: env.AI_IMAGE_COST_USD,
  };
}

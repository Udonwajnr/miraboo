// Money is carried as integer micro-dollars (1 USD = 1,000,000) so sums never drift.
export const usdToMicros = (usd) => Math.round(Number(usd) * 1_000_000);
export const microsToUsd = (micros) => Number(micros) / 1_000_000;

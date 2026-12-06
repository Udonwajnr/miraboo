import { z } from "zod";
import { AI_MODES } from "./enums.js";

// Empty strings in .env mean "not set".
const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : v.trim()));

const optionalNumber = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : Number(v)))
  .pipe(z.number().nonnegative().finite().optional());

const baseSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1).default("mongodb://localhost:27017/mirabo"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  SESSION_SECRET: z.string().min(16, "SESSION_SECRET must be at least 16 characters"),
  AI_MODE: z.enum(AI_MODES).default("demo"),
  GEMINI_API_KEY: optionalString,
  TEXT_MODEL: optionalString,
  GEMINI_IMAGE_MODEL: optionalString,
  GEMINI_PREMIUM_IMAGE_MODEL: optionalString,
  AI_TEXT_COST_USD: optionalNumber,
  AI_IMAGE_COST_USD: optionalNumber,
  AI_BUDGET_LIMIT: z.coerce.number().positive().default(10),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_ROOT: z.string().min(1).default("./data"),
  // Optional: path to a Chromium or Chrome binary for PDF drawing. Leave empty to use the one Playwright installed.
  CHROMIUM_PATH: optionalString,
  STUDIO_ORIGIN: z.string().url().default("http://localhost:3000"),
  // Used only by the seed script to create the first owner account.
  OWNER_EMAIL: optionalString,
  OWNER_PASSWORD: optionalString,
  // Mock pipeline pacing (demo mode). Milliseconds each stage pretends to work.
  MOCK_STAGE_DELAY_MS: z.coerce.number().int().min(0).max(10000).default(150),
});

const LIVE_REQUIRED = [
  "GEMINI_API_KEY",
  "TEXT_MODEL",
  "GEMINI_IMAGE_MODEL",
  "AI_TEXT_COST_USD",
  "AI_IMAGE_COST_USD",
];

export const envSchema = baseSchema.superRefine((env, ctx) => {
  if (env.AI_MODE === "live") {
    for (const key of LIVE_REQUIRED) {
      if (env[key] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when AI_MODE=live`,
        });
      }
    }
  }
});

/**
 * Validate a raw environment object. Throws a readable error listing every problem.
 * Demo mode works with no credentials at all.
 */
export function loadEnv(raw = process.env) {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join(".") || "(env)"}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  return Object.freeze(result.data);
}

/** Returns a copy that is safe to log: secrets are masked. */
export function redactEnv(env) {
  const copy = { ...env };
  for (const key of ["SESSION_SECRET", "GEMINI_API_KEY", "OWNER_PASSWORD"]) {
    if (copy[key]) copy[key] = "[redacted]";
  }
  return copy;
}

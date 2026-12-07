import { z } from "zod";
import { briefObjectSchema } from "./brief.js";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

export const idempotencyKeySchema = z
  .string()
  .regex(/^[\w.:-]{8,100}$/, "Invalid Idempotency-Key");

/** Ask for new words or a new picture for one page. The note is optional, for example "shorter" or "at night". */
export const redoRequestSchema = z.object({
  instruction: z.string().trim().max(200).default(""),
  approveBudget: z.boolean().default(false),
  // "new" draws the page again from the plan. "change" keeps the current picture and changes only what the note says.
  mode: z.enum(["new", "change"]).default("new"),
});

/** Put an earlier picture back on a page. */
export const usePictureSchema = z.object({
  assetId: z.string().min(1).max(64),
});

export const generateRequestSchema = z.object({
  // Paid work needs an explicit yes. Automatic mode runs every technical stage after this.
  approveBudget: z.boolean().default(false),
  // The fingerprint of the estimate the founder saw. If the settings changed since, the approval is stale.
  fingerprint: z.string().length(64).optional(),
});

/** Ask the configuration advisor for settings. Paid, so it needs its own yes. */
export const recommendRequestSchema = z.object({
  prompt: z.string().trim().min(5).max(4000),
  language: z.string().min(2).max(8).default("en"),
  ageMin: z.number().int().min(0).max(99).optional(),
  ageMax: z.number().int().min(0).max(99).optional(),
  category: z.string().max(60).optional(),
  approveBudget: z.boolean().default(false),
});

// Options for the print-ready PDF. Bleed is fixed at 3.175 mm (0.125 inch), what printers such as Amazon KDP ask for.
export const printExportSchema = z.object({
  pageNumbers: z.boolean().default(true),
  footerText: z.string().trim().max(80).optional(),
});

export const bookPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    brief: briefObjectSchema.partial().optional(),
    expectedRevision: z.number().int().min(1).optional(),
  })
  .refine((v) => v.title !== undefined || v.brief !== undefined, {
    message: "Provide a title or a brief change",
  });

export const API_ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "CSRF_FAILED",
  "ORIGIN_NOT_ALLOWED",
  "NOT_FOUND",
  "VALIDATION_FAILED",
  "INVALID_JSON",
  "RATE_LIMITED",
  "STALE_REVISION",
  "STALE_APPROVAL",
  "BOOK_LOCKED",
  "JOB_ACTIVE",
  "JOB_NOT_RETRYABLE",
  "BUDGET_APPROVAL_REQUIRED",
  "BUDGET_EXCEEDED",
  "NOT_READY",
  "INTERNAL",
];

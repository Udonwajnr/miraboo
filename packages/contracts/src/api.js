import { z } from "zod";
import { briefObjectSchema } from "./brief.js";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

export const idempotencyKeySchema = z.string().regex(/^[\w.:-]{8,100}$/, "Invalid Idempotency-Key");

export const generateRequestSchema = z.object({
  // Paid work needs an explicit yes. Automatic mode runs every technical stage after this.
  approveBudget: z.boolean().default(false),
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
  "BOOK_LOCKED",
  "JOB_ACTIVE",
  "JOB_NOT_RETRYABLE",
  "BUDGET_APPROVAL_REQUIRED",
  "BUDGET_EXCEEDED",
  "NOT_READY",
  "INTERNAL",
];

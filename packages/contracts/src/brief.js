import { z } from "zod";
import {
  CATEGORY_KEYS,
  PAGE_SIZES,
  GENERATION_MODES,
  COLOR_MODES,
} from "./enums.js";

export const artDirectionSchema = z.object({
  style: z.string().min(1).max(200),
  palette: z.string().max(200).optional(),
});

/** What the founder submits to start a book. Every Gemini recommendation can be overridden. */
export const briefObjectSchema = z.object({
  prompt: z.string().trim().min(5).max(4000),
  title: z.string().trim().min(1).max(160).optional(),
  // "AUTO" means: let Gemini recommend, the user can still override afterwards.
  category: z.enum([...CATEGORY_KEYS, "AUTO"]).default("AUTO"),
  ageMin: z.number().int().min(0).max(99).default(4),
  ageMax: z.number().int().min(0).max(99).default(7),
  language: z.string().min(2).max(8).default("en"),
  locale: z.string().min(2).max(12).default("en-US"),
  totalPages: z.number().int().min(2).max(300),
  pageSize: z.enum(PAGE_SIZES).default("A4"),
  colorMode: z.enum(COLOR_MODES).default("full"),
  mode: z.enum(GENERATION_MODES).default("guided"),
  artDirection: artDirectionSchema,
  budgetUsd: z.number().positive().max(1000),
  referenceAssetIds: z.array(z.string()).max(8).default([]),
});

const agesInOrder = (b) => b.ageMin <= b.ageMax;
const agesIssue = {
  path: ["ageMax"],
  message: "ageMax must be greater than or equal to ageMin",
};

export const briefSchema = briefObjectSchema.refine(agesInOrder, agesIssue);

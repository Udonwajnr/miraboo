import { z } from "zod";
import {
  PAGE_SIZES,
  GENERATION_MODES,
  COLOR_MODES,
  CUSTOM_SIZE_LIMITS_MM,
} from "./enums.js";
import {
  CATEGORY_KEYS,
  ART_STYLE_KEYS,
  resolveCategoryKey,
  checkBriefAgainstCategory,
} from "./categories.js";

export const artDirectionSchema = z.object({
  style: z.string().min(1).max(200),
  palette: z.string().max(200).optional(),
});

const sizeMm = z
  .number()
  .min(CUSTOM_SIZE_LIMITS_MM.min)
  .max(CUSTOM_SIZE_LIMITS_MM.max);
export const customSizeSchema = z.object({ widthMm: sizeMm, heightMm: sizeMm });

/** What the founder submits to start a book. Every Gemini recommendation can be overridden. */
export const briefObjectSchema = z.object({
  prompt: z.string().trim().min(5).max(4000),
  title: z.string().trim().min(1).max(160).optional(),
  subtitle: z.string().trim().min(1).max(200).optional(),
  // "AUTO" means: let Gemini recommend, the user can still override afterwards.
  // Other names for a category (see categories.js) are turned into the stored identifier here.
  category: z
    .preprocess(
      (v) => (typeof v === "string" ? resolveCategoryKey(v) : v),
      z.enum([...CATEGORY_KEYS, "AUTO"]),
    )
    .default("AUTO"),
  subcategory: z.string().trim().min(1).max(60).optional(),
  audience: z.string().trim().min(1).max(160).optional(),
  ageMin: z.number().int().min(0).max(99).default(4),
  ageMax: z.number().int().min(0).max(99).default(7),
  language: z.string().min(2).max(8).default("en"),
  locale: z.string().min(2).max(12).default("en-US"),
  totalPages: z.number().int().min(2).max(300),
  pageSize: z.enum(PAGE_SIZES).default("A4"),
  customSize: customSizeSchema.optional(),
  colorMode: z.enum(COLOR_MODES).default("full"),
  mode: z.enum(GENERATION_MODES).default("guided"),
  artDirection: artDirectionSchema,
  artStyleKey: z.enum(ART_STYLE_KEYS).optional(),
  // Options that belong to one category (for example line thickness for a coloring book).
  settings: z
    .record(
      z.string().max(40),
      z.union([z.string().max(200), z.number(), z.boolean()]),
    )
    .refine((o) => Object.keys(o).length <= 30, "Too many settings")
    .default({}),
  budgetUsd: z.number().positive().max(1000),
  referenceAssetIds: z.array(z.string()).max(8).default([]),
});

const agesInOrder = (b) => b.ageMin <= b.ageMax;
const agesIssue = {
  path: ["ageMax"],
  message: "ageMax must be greater than or equal to ageMin",
};

export const briefSchema = briefObjectSchema
  .refine(agesInOrder, agesIssue)
  .superRefine((b, ctx) => {
    if (b.pageSize === "CUSTOM" && !b.customSize) {
      ctx.addIssue({
        code: "custom",
        path: ["customSize"],
        message: "A custom page size needs a width and a height.",
      });
    }
    for (const issue of checkBriefAgainstCategory(b))
      ctx.addIssue({
        code: "custom",
        path: issue.path.split("."),
        message: issue.message,
      });
  });

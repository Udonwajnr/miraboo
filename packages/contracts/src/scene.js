import { z } from "zod";
import { PAGE_TYPES } from "./enums.js";

// Geometry is in millimetres, font sizes in points, z-order is explicit.

const baseElement = {
  id: z.string().min(1).max(64),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  rotation: z.number().default(0),
  zIndex: z.number().int().default(0),
  opacity: z.number().min(0).max(1).default(1),
  locked: z.boolean().default(false),
};

export const textElementSchema = z.object({
  ...baseElement,
  type: z.literal("text"),
  text: z.string().max(5000),
  // Links the visible text to its semantic value. Editing text must update the linked
  // value, or the element is explicitly marked as an override.
  contentKey: z.string().max(64).optional(),
  override: z.boolean().default(false),
  fontFamily: z.string().min(1).max(64),
  fontSizePt: z.number().positive().max(300),
  align: z.enum(["left", "center", "right"]).default("left"),
    bold: z.boolean().default(false),
  italic: z.boolean().default(false),
  lineHeight: z.number().positive().max(4).default(1.3),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1E2B26"),
});

export const imageElementSchema = z.object({
  ...baseElement,
  type: z.literal("image"),
  assetId: z.string().min(1),
  fit: z.enum(["cover", "contain", "fill"]).default("cover"),
  crop: z
    .object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() })
    .optional(),
});

export const shapeElementSchema = z.object({
  ...baseElement,
  type: z.literal("shape"),
  shape: z.enum(["rect", "ellipse", "line"]),
  fill: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  stroke: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  strokeWidthMm: z.number().min(0).default(0),
});

// Deterministic, code-generated exercises (tracing paths, mazes, word grids, matching).
export const vectorExerciseElementSchema = z.object({
  ...baseElement,
  type: z.literal("vectorExercise"),
  exerciseKind: z.enum(["tracing", "maze", "wordSearch", "matching", "counting", "dotToDot", "answerKey"]),
  seed: z.string().min(1),
  payload: z.record(z.unknown()),
});

export const groupElementSchema = z.object({
  ...baseElement,
  type: z.literal("group"),
  children: z.array(z.lazy(() => elementSchema)).max(200),
});

export const elementSchema = z.discriminatedUnion("type", [
  textElementSchema,
  imageElementSchema,
  shapeElementSchema,
  vectorExerciseElementSchema,
  groupElementSchema,
]);

export const sceneSchema = z
  .object({
    widthMm: z.number().positive(),
    heightMm: z.number().positive(),
    background: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#FFFFFF"),
    elements: z.array(elementSchema).max(500),
  })
  .superRefine((scene, ctx) => {
    const seen = new Set();
    for (const [i, el] of scene.elements.entries()) {
      if (seen.has(el.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["elements", i, "id"],
          message: `Duplicate element id "${el.id}"`,
        });
      }
      seen.add(el.id);
    }
  });

export const pageSchema = z.object({
  id: z.string().min(1).max(64), // stable across reordering
  order: z.number().int().min(1),
  type: z.enum(PAGE_TYPES),
  revision: z.number().int().min(1).default(1),
  content: z.record(z.unknown()).default({}), // semantic content, separate from layout
  illustrationPrompt: z
    .object({ scene: z.string().max(1000), refs: z.array(z.string()).default([]) })
    .optional(),
  templateKey: z.string().optional(),
  templateVersion: z.number().int().optional(),
  scene: sceneSchema,
});

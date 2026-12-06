import { z } from "zod";

/**
 * Provider adapter contract. The mock adapter and the live Gemini adapter (Phase B1)
 * must both satisfy it, so the rest of the system never knows which one it is using.
 *
 *   generateStructured({ task, schema, input, promptVersion, model })
 *     -> { data, usage, provider, model, requestId }
 *   generateImage({ prompt, references, aspectRatio, resolution, model })
 *     -> { bytes, mimeType, width, height, usage, requestId, provider, model }
 *   editImage({ sourceAsset, prompt, references, model })
 *     -> same shape as generateImage
 */

export const usageSchema = z.object({
  inputTokens: z.number().int().min(0).default(0),
  outputTokens: z.number().int().min(0).default(0),
  images: z.number().int().min(0).default(0),
});

export const structuredResultSchema = z.object({
  data: z.unknown(),
  usage: usageSchema,
  provider: z.string().min(1),
  model: z.string().min(1),
  requestId: z.string().min(1),
});

export const imageResultSchema = z.object({
  bytes: z.instanceof(Buffer),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  usage: usageSchema,
  provider: z.string().min(1),
  model: z.string().min(1),
  requestId: z.string().min(1),
});

export const ASPECT_RATIOS = ["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2"];

export class AdapterError extends Error {
  /**
   * @param {string} code  e.g. QUOTA, INVALID_JSON, UNSUPPORTED_INPUT, TIMEOUT, SAFETY
   * @param {{retryable?: boolean}} opts transient errors (429, 5xx, timeouts) are retryable;
   *   invalid schema or safety errors need a correction, not a retry.
   */
  constructor(code, message, { retryable = false } = {}) {
    super(message);
    this.name = "AdapterError";
    this.code = code;
    this.retryable = retryable;
  }
}

export function assertStructuredResult(result) {
  return structuredResultSchema.parse(result);
}

export function assertImageResult(result) {
  return imageResultSchema.parse(result);
}

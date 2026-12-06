import { createHash, randomUUID } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { zodToJsonSchema } from "zod-to-json-schema";
import sharp from "sharp";
import { AdapterError, ASPECT_RATIOS } from "./contract.js";
import { PROMPTS } from "./prompts.js";
import { slimSchema } from "./schema.js";

const PROVIDER = "gemini";
const MAX_REFERENCES = 3;
const BLOCKED = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY", "RECITATION"]);
const redact = (text) => String(text).replace(/AIza[\w-]{20,}/g, "[redacted]").slice(0, 300);

/** Turn any provider or network error into an AdapterError. Only transient ones are retryable. */
export function mapProviderError(err) {
  if (err instanceof AdapterError) return err;
  const status = Number(err?.status ?? err?.code);
  const text = String(err?.message ?? err);
  if (status === 429) return new AdapterError("QUOTA", "The provider rate limit or quota was hit.", { retryable: true });
  if (status === 408 || status === 504 || /timeout|timed out|aborted/i.test(text)) return new AdapterError("TIMEOUT", "The provider took too long to answer.", { retryable: true });
  if (status >= 500) return new AdapterError("PROVIDER_ERROR", `The provider had a server error (${status}).`, { retryable: true });
  if (status === 401 || status === 403) return new AdapterError("AUTH_ERROR", "The provider rejected the API credentials.", { retryable: false });
  if (status === 400 || status === 404) return new AdapterError("INVALID_REQUEST", redact(text), { retryable: false });
  if (/fetch failed|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(text)) return new AdapterError("NETWORK", "Could not reach the provider.", { retryable: true });
  return new AdapterError("UNKNOWN", redact(text), { retryable: false });
}

const readText = (response) =>
  response?.text ?? response?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";

function readUsage(response) {
  const m = response?.usageMetadata ?? {};
  return { inputTokens: m.promptTokenCount ?? 0, outputTokens: (m.candidatesTokenCount ?? 0) + (m.thoughtsTokenCount ?? 0), images: 0 };
}

const stripFence = (t) => t.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");

/**
 * Live adapter. Same contract as the mock. Text only for now: images arrive in Phase B2.
 * `client` can be injected so tests never touch the network.
 */
export function createGeminiAdapter({ apiKey, textModel, imageModel, client, timeoutMs = 90_000, maxRepairs = 1 }) {
  if (!client && !apiKey) throw new Error("GEMINI_API_KEY is required for the live adapter");
  if (!textModel) throw new Error("TEXT_MODEL is required for the live adapter");
  const ai = client ?? new GoogleGenAI({ apiKey });

  async function runImage({ parts, aspectRatio, model }) {
    if (!model) throw new AdapterError("UNSUPPORTED_INPUT", "GEMINI_IMAGE_MODEL is not set");
    let response;
    try {
      response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: { responseModalities: ["IMAGE"], ...(aspectRatio ? { imageConfig: { aspectRatio } } : {}), httpOptions: { timeout: timeoutMs } },
      });
    } catch (err) {
      throw mapProviderError(err);
    }
    const tokens = readUsage(response);
    const finish = response?.candidates?.[0]?.finishReason;
    const tokenUsage = { inputTokens: tokens.inputTokens, outputTokens: tokens.outputTokens, images: 0 };
    if (response?.promptFeedback?.blockReason || BLOCKED.has(finish)) {
      throw Object.assign(new AdapterError("SAFETY", "The provider declined to draw this image for safety reasons.", { retryable: false }), { usage: { inputTokens: 0, outputTokens: 0, images: 0 } });
    }
    const imagePart = response?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!imagePart) {
      // The model answered with text instead of a picture. Worth one more try, and the tokens were used.
      throw Object.assign(new AdapterError("NO_IMAGE", "The provider returned no image.", { retryable: true }), { usage: tokenUsage });
    }
    const bytes = Buffer.from(imagePart.inlineData.data, "base64");
    let meta;
    try {
      meta = await sharp(bytes).metadata();
    } catch {
      throw Object.assign(new AdapterError("NO_IMAGE", "The provider returned unreadable image data.", { retryable: true }), { usage: tokenUsage });
    }
    const mimeType = imagePart.inlineData.mimeType ?? "image/png";
    return {
      bytes,
      mimeType,
      width: meta.width,
      height: meta.height,
      // Images are priced per picture, so tokens are not charged on top.
      usage: { inputTokens: 0, outputTokens: 0, images: 1 },
      provider: PROVIDER,
      model,
      requestId: response?.responseId ?? `gemini-${randomUUID()}`,
    };
  }

  return {
    provider: PROVIDER,
    textModel,
    imageModel,

    async generateStructured({ task, schema, input = {}, promptVersion, model }) {
      const prompt = PROMPTS[task];
      if (!prompt) throw new AdapterError("UNSUPPORTED_INPUT", `No prompt is defined for task "${task}"`);
      if (!schema) throw new AdapterError("UNSUPPORTED_INPUT", "A Zod schema is required");
      const useModel = model ?? textModel;
      const full = zodToJsonSchema(schema, { $refStrategy: "none", target: "jsonSchema7" });
      delete full.$schema;
      const jsonSchema = slimSchema(full); // shape only; Zod enforces the limits on the answer

      let contents = [{ role: "user", parts: [{ text: JSON.stringify(input) }] }];
      const usage = { inputTokens: 0, outputTokens: 0, images: 0 };
      let problem = "";
      let requestId = `gemini-${randomUUID()}`;

      for (let attempt = 0; attempt <= maxRepairs; attempt++) {
        let response;
        try {
          response = await ai.models.generateContent({
            model: useModel,
            contents,
            config: {
              systemInstruction: prompt.system,
              responseMimeType: "application/json",
              responseJsonSchema: jsonSchema,
              temperature: prompt.temperature,
              httpOptions: { timeout: timeoutMs },
            },
          });
        } catch (err) {
          throw Object.assign(mapProviderError(err), { usage: { ...usage } });
        }
        const u = readUsage(response);
        usage.inputTokens += u.inputTokens;
        usage.outputTokens += u.outputTokens;
        requestId = response?.responseId ?? requestId;

        const finish = response?.candidates?.[0]?.finishReason;
        if (response?.promptFeedback?.blockReason || BLOCKED.has(finish)) {
          throw Object.assign(new AdapterError("SAFETY", "The provider declined this request for safety reasons.", { retryable: false }), { usage: { ...usage } });
        }
        const text = readText(response);
        if (finish === "MAX_TOKENS") {
          throw Object.assign(new AdapterError("INVALID_JSON", "The answer was cut off. Ask for fewer pages at a time.", { retryable: false }), { usage: { ...usage } });
        }

        let parsed;
        try {
          parsed = JSON.parse(stripFence(text));
        } catch {
          problem = "The reply was not valid JSON.";
        }
        if (parsed !== undefined) {
          const checked = schema.safeParse(parsed);
          if (checked.success) {
            return { data: checked.data, usage, provider: PROVIDER, model: useModel, requestId, promptVersion: promptVersion ?? prompt.version };
          }
          problem = checked.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
        }
        // One bounded repair: show the model its own answer and what was wrong with it.
        contents = [
          ...contents,
          { role: "model", parts: [{ text: text || "(empty)" }] },
          { role: "user", parts: [{ text: `Your previous reply was rejected: ${problem} Return corrected JSON only.` }] },
        ];
      }
      throw Object.assign(new AdapterError("INVALID_JSON", `The provider did not return valid output: ${problem}`, { retryable: false }), { usage: { ...usage } });
    },

    /** Reference images (character sheets) are sent as inline data so the model can match them. */
    async generateImage({ prompt, references = [], aspectRatio = "1:1", model }) {
      if (typeof prompt !== "string" || !prompt.trim()) throw new AdapterError("UNSUPPORTED_INPUT", "An image prompt is required");
      if (!ASPECT_RATIOS.includes(aspectRatio)) throw new AdapterError("UNSUPPORTED_INPUT", `Unsupported aspect ratio "${aspectRatio}"`);
      if (references.length > MAX_REFERENCES) throw new AdapterError("UNSUPPORTED_INPUT", `At most ${MAX_REFERENCES} reference images are supported`);
      const parts = [
        ...references.map((r) => ({ inlineData: { mimeType: r.mimeType ?? "image/png", data: r.bytes.toString("base64") } })),
        { text: prompt },
      ];
      return runImage({ parts, aspectRatio, model: model ?? imageModel });
    },

    async editImage({ sourceAsset, prompt, references = [], model }) {
      if (!sourceAsset?.bytes) throw new AdapterError("UNSUPPORTED_INPUT", "editImage needs sourceAsset.bytes");
      if (typeof prompt !== "string" || !prompt.trim()) throw new AdapterError("UNSUPPORTED_INPUT", "An edit prompt is required");
      if (references.length + 1 > MAX_REFERENCES) throw new AdapterError("UNSUPPORTED_INPUT", `At most ${MAX_REFERENCES} input images are supported`);
      const parts = [
        { inlineData: { mimeType: sourceAsset.mimeType ?? "image/png", data: sourceAsset.bytes.toString("base64") } },
        ...references.map((r) => ({ inlineData: { mimeType: r.mimeType ?? "image/png", data: r.bytes.toString("base64") } })),
        { text: prompt },
      ];
      return runImage({ parts, aspectRatio: null, model: model ?? imageModel });
    },
  };
}

export const inputHash = (task, input) => createHash("sha256").update(`${task}\n${JSON.stringify(input)}`).digest("hex");

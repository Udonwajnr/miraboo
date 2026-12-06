// Gemini refuses response schemas that are "too complex": long arrays, many string length limits,
// patterns. The limits we care about are checked again by Zod on our side after the answer comes back
// (with one repair try), so the schema sent to the provider keeps only the shape: fields, types, enums.
const DROP = new Set([
  "maxItems", "minItems", "maxLength", "minLength", "pattern", "format",
  "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
  "uniqueItems", "minProperties", "maxProperties", "default",
]);

export function slimSchema(node) {
  if (Array.isArray(node)) return node.map(slimSchema);
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (DROP.has(key)) continue;
    out[key] = key === "properties" && value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([name, sub]) => [name, slimSchema(sub)]))
      : slimSchema(value);
  }
  return out;
}

// The logic behind the New book form, kept out of the page so it can be tested.
// Nothing here talks to the network.

export const INCH_MM = 25.4;
export const toMm = (value, unit) => Math.round(Number(value) * (unit === "in" ? INCH_MM : 1) * 100) / 100;

/** Fields that take their starting value from the category, until the founder changes them by hand. */
export const DEFAULTED = ["ageMin", "ageMax", "totalPages", "pageSize", "artStyleKey"];

export const FIELD_LABEL = {
  ageMin: "age from", ageMax: "age to", totalPages: "page count", pageSize: "page size", artStyleKey: "art style",
};

export const emptyForm = () => ({
  prompt: "", title: "", subtitle: "", audience: "", category: "AUTO", subcategory: "", language: "en",
  ageMin: 4, ageMax: 7, totalPages: 24, pageSize: "A4", customW: "6", customH: "9", customUnit: "in",
  artStyleKey: "WATERCOLOR", style: "soft watercolour", palette: "", mode: "guided", budgetUsd: 5, settings: {},
});

const optionValueOk = (def, value) => {
  if (def.type === "number") return typeof value === "number" && value >= def.min && value <= def.max;
  if (def.type === "select") return def.choices.includes(value);
  if (def.type === "boolean") return typeof value === "boolean";
  return typeof value === "string";
};

/** Starting values for a category's own options. A value the founder already set is kept if it still fits. */
export function settingsFor(category, previous = {}) {
  if (!category) return {};
  return Object.fromEntries(category.options.map((o) => [o.key, previous[o.key] !== undefined && optionValueOk(o, previous[o.key]) ? previous[o.key] : o.default]));
}

/** Names of options the founder has set that the new category does not have. Switching would lose them. */
export function settingsThatWouldBeLost(form, nextCategory, defaultsOf) {
  const keep = new Set((nextCategory?.options ?? []).map((o) => o.key));
  return Object.entries(form.settings ?? {})
    .filter(([key, value]) => !keep.has(key) && value !== "" && value !== defaultsOf?.[key])
    .map(([key]) => key);
}

/**
 * Moves the form to a category. Fields the founder never touched take the category's defaults.
 * Fields they changed by hand are kept, and listed so the form can say so.
 */
export function applyCategory(form, touched, category, artStyles = []) {
  if (!category) return { form: { ...form, category: "AUTO", subcategory: "", settings: {} }, kept: [] };
  const d = category.defaults ?? {};
  const wanted = { ageMin: category.ageMin, ageMax: Math.min(category.ageMax, 18), totalPages: d.pageCount, pageSize: d.size, artStyleKey: d.style };
  const next = { ...form, category: category.key, subcategory: "", settings: settingsFor(category, form.settings) };
  const kept = [];
  for (const field of DEFAULTED) {
    if (wanted[field] === undefined) continue;
    if (touched.has(field)) { if (form[field] !== wanted[field]) kept.push({ field, label: FIELD_LABEL[field], value: form[field], suggested: wanted[field] }); continue; }
    next[field] = wanted[field];
  }
  const preset = artStyles.find((a) => a.key === next.artStyleKey);
  if (preset && !touched.has("artStyleKey") && preset.key !== "CUSTOM") { next.style = preset.prompt; if (!touched.has("palette")) next.palette = preset.palette; }
  return { form: next, kept };
}

/** Choosing a style preset fills the style text and the colours (unless the founder wrote their own colours). */
export function applyArtStyle(form, touched, preset) {
  if (!preset) return form;
  if (preset.key === "CUSTOM") return { ...form, artStyleKey: "CUSTOM" };
  return { ...form, artStyleKey: preset.key, style: preset.prompt, palette: touched.has("palette") ? form.palette : preset.palette };
}

/** The request body the API expects. Empty fields are left out so the server applies its own defaults. */
export function toBriefBody(form, category) {
  const body = {
    prompt: form.prompt.trim(),
    category: form.category,
    language: form.language,
    ageMin: Number(form.ageMin),
    ageMax: Number(form.ageMax),
    totalPages: Number(form.totalPages),
    pageSize: form.pageSize,
    mode: form.mode,
    artDirection: { style: form.style.trim() || "soft watercolour", ...(form.palette.trim() ? { palette: form.palette.trim() } : {}) },
    budgetUsd: Number(form.budgetUsd),
  };
  if (form.title.trim()) body.title = form.title.trim();
  if (form.subtitle.trim()) body.subtitle = form.subtitle.trim();
  if (form.audience.trim()) body.audience = form.audience.trim();
  if (form.subcategory) body.subcategory = form.subcategory;
  if (form.artStyleKey && form.artStyleKey !== "CUSTOM") body.artStyleKey = form.artStyleKey;
  if (form.pageSize === "CUSTOM") body.customSize = { widthMm: toMm(form.customW, form.customUnit), heightMm: toMm(form.customH, form.customUnit) };
  const allowed = new Set((category?.options ?? []).map((o) => o.key));
  const settings = Object.fromEntries(Object.entries(form.settings ?? {}).filter(([key, value]) => allowed.has(key) && value !== ""));
  if (Object.keys(settings).length) body.settings = settings;
  return body;
}

/** The rows of a recommendation, as the founder sees them. Each one can be accepted or left out. */
export function adviceRows(rec, sizes = [], styles = []) {
  if (!rec) return [];
  const sizeLabel = sizes.find((s) => s.key === rec.size)?.label ?? rec.size;
  const rows = [
    ["category", "Type of book", rec.category],
    rec.subcategory && ["subcategory", "Subcategory", rec.subcategory],
    ["title", "Title", rec.title],
    rec.subtitle && ["subtitle", "Subtitle", rec.subtitle],
    ["ages", "Ages", `${rec.ageMin} to ${rec.ageMax}`],
    ["language", "Language", rec.language],
    ["pageCount", "Pages (covers included)", String(rec.pageCount)],
    ["size", "Page size", sizeLabel],
    ["artStyle", "Art style", styles.find((s) => s.key === rec.artStyle)?.label ?? rec.artStyle],
    rec.palette?.length && ["palette", "Colours", rec.palette.join(", ")],
    rec.learningObjectives?.length && ["objectives", "What it teaches", rec.learningObjectives.join("; ")],
  ];
  return rows.filter(Boolean).map(([key, label, value]) => ({ key, label, value }));
}

/** Puts the accepted rows of a recommendation into the form. Returns the new form and the fields now set by hand. */
export function applyAdvice(form, rec, accepted, { categories = [], styles = [] } = {}) {
  let next = { ...form };
  const touched = [];
  const take = (key) => accepted.has(key);
  const category = take("category") ? categories.find((c) => c.key === rec.category) : categories.find((c) => c.key === form.category);
  if (take("category") && category) { next.category = category.key; next.settings = settingsFor(category, {}); next.subcategory = ""; }
  if (take("subcategory") && rec.subcategory) next.subcategory = rec.subcategory;
  if (take("title")) next.title = rec.title;
  if (take("subtitle") && rec.subtitle) next.subtitle = rec.subtitle;
  if (take("ages")) { next.ageMin = rec.ageMin; next.ageMax = rec.ageMax; touched.push("ageMin", "ageMax"); }
  if (take("language")) next.language = rec.language;
  if (take("pageCount")) { next.totalPages = rec.pageCount; touched.push("totalPages"); }
  if (take("size")) { next.pageSize = rec.size; touched.push("pageSize"); }
  if (take("artStyle")) {
    const preset = styles.find((s) => s.key === rec.artStyle);
    next.artStyleKey = rec.artStyle;
    if (preset && preset.key !== "CUSTOM") next.style = preset.prompt;
    touched.push("artStyleKey");
  }
  if (take("palette") && rec.palette?.length) { next.palette = rec.palette.join(", "); touched.push("palette"); }
  if (take("objectives") && rec.learningObjectives?.length && category?.options.some((o) => o.key === "learningObjectives")) {
    next.settings = { ...next.settings, learningObjectives: rec.learningObjectives.join("; ").slice(0, 200) };
  }
  return { form: next, touched };
}

/** Plain words for an estimate that the server could not work out. */
export const problemLines = (error) => (error ? [error.message, ...(Array.isArray(error.details) ? error.details.map((d) => d.message) : [])] : []);

export const LANGUAGES = [["en", "English"], ["fr", "French"], ["es", "Spanish"], ["pt", "Portuguese"], ["de", "German"], ["ar", "Arabic"], ["yo", "Yoruba"], ["ha", "Hausa"], ["ig", "Igbo"]];
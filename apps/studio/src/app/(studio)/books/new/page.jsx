"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, usd } from "@/lib/api";
import {
  Badge,
  Button,
  Card,
  ErrorNote,
  Field,
  inputClass,
} from "@/components/ui";
import {
  LANGUAGES,
  adviceRows,
  applyAdvice,
  applyArtStyle,
  applyCategory,
  emptyForm,
  problemLines,
  settingsThatWouldBeLost,
  toBriefBody,
  toMm,
} from "@/lib/newBook";

/** One input for one category option, drawn from the option's description. */
function OptionField({ def, value, onChange }) {
  if (def.type === "boolean") {
    return (
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1 accent-[#2c9b76]"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>
          <span className="font-semibold">{def.label}</span>
          {def.help && (
            <span className="block text-xs text-muted">{def.help}</span>
          )}
        </span>
      </label>
    );
  }
  return (
    <Field label={def.label} hint={def.help}>
      {def.type === "select" ? (
        <select
          className={inputClass}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {def.choices.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      ) : def.type === "number" ? (
        <input
          className={inputClass}
          type="number"
          min={def.min}
          max={def.max}
          value={value}
          onChange={(e) =>
            onChange(e.target.value === "" ? "" : Number(e.target.value))
          }
        />
      ) : (
        <input
          className={inputClass}
          maxLength={def.maxLength}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** Searchable list of categories grouped by kind. Switched-off ones say Coming soon and cannot be picked. */
function CategoryPicker({ categories, groups, value, onPick }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const matches = (c) =>
    !needle ||
    `${c.name} ${c.description} ${c.subcategories.join(" ")}`
      .toLowerCase()
      .includes(needle);
  const item = (key, title, note, on, disabled, extra) => (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onPick(key)}
      className={`flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left ${on ? "border-brand bg-brand-soft" : "border-line bg-white hover:border-brand"} ${disabled ? "cursor-not-allowed opacity-60 hover:border-line" : ""}`}
    >
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted">{note}</span>
      </span>
      {extra}
    </button>
  );
  return (
    <div>
      <input
        className={`${inputClass} mb-3`}
        type="search"
        aria-label="Search book types"
        placeholder="Search book types, for example coloring or math"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div role="radiogroup" aria-label="Type of book" className="space-y-4">
        {!needle &&
          item(
            "AUTO",
            "Let Miraboo choose",
            "Miraboo reads your idea and picks the best match.",
            value === "AUTO",
            false,
          )}
        {groups.map((group) => {
          const list = categories.filter(
            (c) => c.group === group && matches(c),
          );
          if (!list.length) return null;
          return (
            <div key={group}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                {group}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {list.map((c) =>
                  item(
                    c.key,
                    c.name,
                    c.description,
                    value === c.key,
                    !c.enabled,
                    !c.enabled ? <Badge tone="warn">Coming soon</Badge> : null,
                  ),
                )}
              </div>
            </div>
          );
        })}
        {needle && !categories.some(matches) && (
          <p className="text-sm text-muted">Nothing matches "{q}".</p>
        )}
      </div>
    </div>
  );
}

export default function NewBookPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: () => api("/categories"),
    staleTime: Infinity,
  });
  const optionsQuery = useQuery({
    queryKey: ["book-options"],
    queryFn: () => api("/books/options"),
    staleTime: Infinity,
  });
  const categories = categoriesQuery.data ?? [];
  const options = optionsQuery.data;
  const styles = options?.artStyles ?? [];

  const [f, setF] = useState(emptyForm);
  const [touched, setTouched] = useState(() => new Set());
  const [kept, setKept] = useState([]);
  const [idea, setIdea] = useState({
    approved: false,
    rec: null,
    accepted: new Set(),
  });

  const category = categories.find((c) => c.key === f.category) ?? null;
  const touch = (...fields) => setTouched((t) => new Set([...t, ...fields]));
  const set =
    (key, mark = true) =>
    (e) => {
      const v = e.target.value;
      setF((s) => ({ ...s, [key]: v }));
      if (mark) touch(key);
    };
  const setNum = (key) => (e) => {
    setF((s) => ({
      ...s,
      [key]: e.target.value === "" ? "" : Number(e.target.value),
    }));
    touch(key);
  };

  const pickCategory = (key) => {
    const next = key === "AUTO" ? null : categories.find((c) => c.key === key);
    if (key !== "AUTO" && (!next || !next.enabled)) return;
    const lost = settingsThatWouldBeLost(
      f,
      next,
      Object.fromEntries(
        (category?.options ?? []).map((o) => [o.key, o.default]),
      ),
    );
    if (
      lost.length &&
      !window.confirm(
        `Changing the type clears these options, because the new type does not have them: ${lost.join(", ")}. Continue?`,
      )
    )
      return;
    const result = applyCategory(f, touched, next, styles);
    setF(result.form);
    setKept(result.kept);
  };

  const pickStyle = (key) => {
    setF((s) =>
      applyArtStyle(
        s,
        touched,
        styles.find((a) => a.key === key),
      ),
    );
    touch("artStyleKey");
  };
  const setOption = (key) => (value) =>
    setF((s) => ({ ...s, settings: { ...s.settings, [key]: value } }));

  // The estimate does not depend on the idea, so typing in the idea box never asks the server again.
  const estimateBody = useMemo(
    () => ({
      ...toBriefBody({ ...f, prompt: "estimate" }, category),
      budgetUsd: Number(f.budgetUsd) || 1,
    }),
    [f, category],
  );
  const ready = [f.ageMin, f.ageMax, f.totalPages, f.budgetUsd].every(
    (n) => n !== "" && Number.isFinite(Number(n)),
  );
  const estimate = useQuery({
    queryKey: ["new-estimate", estimateBody],
    queryFn: () =>
      api("/books/estimate", { method: "POST", body: estimateBody }),
    enabled: ready && Boolean(options),
    retry: false,
    placeholderData: (prev) => prev,
  });

  const suggest = useMutation({
    mutationFn: () =>
      api("/books/recommend", {
        method: "POST",
        body: {
          prompt: f.prompt.trim(),
          language: f.language,
          approveBudget: true,
          ...(f.category !== "AUTO" ? { category: f.category } : {}),
        },
      }),
    onSuccess: (data) =>
      setIdea((s) => ({
        ...s,
        rec: data.recommendation,
        accepted: new Set(
          adviceRows(data.recommendation, options?.pageSizes, styles).map(
            (r) => r.key,
          ),
        ),
      })),
  });

  const useAdvice = () => {
    const { form, touched: more } = applyAdvice(f, idea.rec, idea.accepted, {
      categories: categories.filter((c) => c.enabled),
      styles,
    });
    setF(form);
    touch(...more);
    setKept([]);
    setIdea({ approved: false, rec: null, accepted: new Set() });
  };

  const create = useMutation({
    mutationFn: () =>
      api("/books", { method: "POST", body: toBriefBody(f, category) }),
    onSuccess: (book) => {
      queryClient.invalidateQueries({ queryKey: ["books"] });
      router.push(`/books/${book.id}`);
    },
  });

  const rows = adviceRows(idea.rec, options?.pageSizes, styles);
  const subcategories = category?.subcategories ?? [];
  const priced = estimate.data?.priced;
  const overLimit =
    estimate.data?.priced && estimate.data.generateUsd > Number(f.budgetUsd);
  const fieldErrors = create.error?.details;
  const sizeNote = options?.pageSizes?.find((s) => s.key === f.pageSize);
  const customOk =
    f.pageSize !== "CUSTOM" ||
    (toMm(f.customW, f.customUnit) >= options?.customSizeLimitsMm.min &&
      toMm(f.customW, f.customUnit) <= options?.customSizeLimitsMm.max &&
      toMm(f.customH, f.customUnit) >= options?.customSizeLimitsMm.min &&
      toMm(f.customH, f.customUnit) <= options?.customSizeLimitsMm.max);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/" className="text-sm text-muted hover:text-ink">
        Back to books
      </Link>
      <h1 className="mb-1 mt-2 font-display text-3xl">New book</h1>
      <p className="mb-6 text-sm text-muted">
        Nothing is spent yet. You see the cost and approve it before any model
        is called.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        className="space-y-5"
      >
        <Card className="space-y-4">
          <Field
            label="What is the book about?"
            hint="A sentence or two is enough. Miraboo plans the pages from this."
          >
            <textarea
              className={`${inputClass} min-h-28`}
              required
              minLength={5}
              value={f.prompt}
              onChange={set("prompt", false)}
              placeholder="A little rabbit learns to be brave at bedtime"
            />
          </Field>

          <div className="rounded-xl bg-cream p-3.5">
            <p className="text-sm font-semibold">
              Want a suggestion for the settings?
            </p>
            <p className="mt-1 text-xs text-muted">
              Gemini reads your idea and suggests a type, ages, page count, size
              and style. You choose which suggestions to keep. A suggestion is a
              creative guess, not proof that people will buy it.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  className="accent-[#2c9b76]"
                  checked={idea.approved}
                  onChange={(e) =>
                    setIdea((s) => ({ ...s, approved: e.target.checked }))
                  }
                />
                I approve the cost:{" "}
                {options?.advisorPriced ? (
                  <strong>about {usd(options.advisorCostUsd)}</strong>
                ) : (
                  <strong>free in demo mode</strong>
                )}
              </label>
              <Button
                type="button"
                variant="soft"
                className="!py-1.5"
                disabled={!idea.approved || f.prompt.trim().length < 5}
                busy={suggest.isPending}
                onClick={() => suggest.mutate()}
              >
                Suggest settings
              </Button>
            </div>
            <ErrorNote error={suggest.error} />
            {idea.rec && (
              <div className="mt-3 rounded-xl border border-line bg-white p-3.5">
                <p className="text-sm font-semibold">Suggested settings</p>
                <p className="mt-1 text-xs text-muted">{idea.rec.rationale}</p>
                <ul className="mt-2 divide-y divide-line">
                  {rows.map((r) => (
                    <li key={r.key}>
                      <label className="flex items-start gap-2.5 py-1.5 text-sm">
                        <input
                          type="checkbox"
                          className="mt-1 accent-[#2c9b76]"
                          checked={idea.accepted.has(r.key)}
                          onChange={(e) =>
                            setIdea((s) => {
                              const a = new Set(s.accepted);
                              if (e.target.checked) a.add(r.key);
                              else a.delete(r.key);
                              return { ...s, accepted: a };
                            })
                          }
                        />
                        <span>
                          <span className="text-xs text-muted">{r.label}</span>
                          <span className="block">{r.value}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {idea.rec.additionalPages?.length > 0 && (
                  <p className="mt-1 text-xs text-muted">
                    Extra pages it suggests:{" "}
                    {idea.rec.additionalPages
                      .join(", ")
                      .toLowerCase()
                      .replaceAll("_", " ")}
                    .
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <Button
                    type="button"
                    className="!py-1.5"
                    disabled={!idea.accepted.size}
                    onClick={useAdvice}
                  >
                    Use the ticked ones
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="!py-1.5"
                    onClick={() =>
                      setIdea({
                        approved: false,
                        rec: null,
                        accepted: new Set(),
                      })
                    }
                  >
                    Not now
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-display text-xl">Type of book</h2>
          {categoriesQuery.isPending ? (
            <p className="text-sm text-muted">Loading the types…</p>
          ) : (
            <CategoryPicker
              categories={categories}
              groups={options?.groups ?? []}
              value={f.category}
              onPick={pickCategory}
            />
          )}
          <ErrorNote error={categoriesQuery.error} />
          {kept.length > 0 && (
            <p className="rounded-xl bg-sun/25 px-3.5 py-2.5 text-xs">
              Kept your own{" "}
              {kept.map((k) => `${k.label} (${k.value})`).join(", ")}. This type
              usually starts with{" "}
              {kept
                .map((k) =>
                  String(k.suggested).toLowerCase().replaceAll("_", " "),
                )
                .join(", ")}
              .
            </p>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="font-display text-xl">Details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Title"
              hint="Optional. Leave empty to let Miraboo suggest one."
            >
              <input
                className={inputClass}
                value={f.title}
                onChange={set("title", false)}
              />
            </Field>
            <Field label="Subtitle" hint="Optional">
              <input
                className={inputClass}
                value={f.subtitle}
                onChange={set("subtitle", false)}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Subcategory">
              <select
                className={inputClass}
                value={f.subcategory}
                onChange={set("subcategory", false)}
                disabled={!subcategories.length}
              >
                <option value="">
                  {subcategories.length ? "Any" : "Choose a type first"}
                </option>
                {subcategories.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Language">
              <select
                className={inputClass}
                value={f.language}
                onChange={set("language", false)}
              >
                {LANGUAGES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Who is it for"
              hint="Optional, for example parents of toddlers"
            >
              <input
                className={inputClass}
                value={f.audience}
                maxLength={160}
                onChange={set("audience", false)}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Age from">
              <input
                className={inputClass}
                type="number"
                min="0"
                max="99"
                value={f.ageMin}
                onChange={setNum("ageMin")}
              />
            </Field>
            <Field label="Age to">
              <input
                className={inputClass}
                type="number"
                min="0"
                max="99"
                value={f.ageMax}
                onChange={setNum("ageMax")}
              />
            </Field>
            <Field
              label="Total pages"
              hint="Every page in the PDF, front and back covers included."
            >
              <input
                className={inputClass}
                type="number"
                min="2"
                max="300"
                value={f.totalPages}
                onChange={setNum("totalPages")}
              />
            </Field>
          </div>
        </Card>

        {category && category.options.length > 0 && (
          <Card className="space-y-4">
            <div>
              <h2 className="font-display text-xl">
                Options for {category.name.toLowerCase()}
              </h2>
              <p className="text-xs text-muted">
                These guide the model. Change only what matters to you.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {category.options.map((def) => (
                <div
                  key={def.key}
                  className={def.type === "boolean" ? "self-end pb-2" : ""}
                >
                  <OptionField
                    def={def}
                    value={f.settings[def.key] ?? def.default}
                    onChange={setOption(def.key)}
                  />
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card className="space-y-4">
          <h2 className="font-display text-xl">Page size and look</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Page size"
              hint={
                sizeNote?.widthMm
                  ? `${sizeNote.widthMm} x ${sizeNote.heightMm} mm`
                  : undefined
              }
            >
              <select
                className={inputClass}
                value={f.pageSize}
                onChange={set("pageSize")}
              >
                {(
                  options?.pageSizes ?? [
                    { key: "A4", label: "A4 (210 x 297 mm)" },
                  ]
                ).map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Art style">
              <select
                className={inputClass}
                value={f.artStyleKey}
                onChange={(e) => pickStyle(e.target.value)}
              >
                {styles.map((a) => (
                  <option key={a.key} value={a.key}>
                    {a.label}
                  </option>
                ))}
                {!styles.length && (
                  <option value="WATERCOLOR">Watercolor</option>
                )}
              </select>
            </Field>
          </div>
          {f.pageSize === "CUSTOM" && (
            <div className="grid items-end gap-4 sm:grid-cols-3">
              <Field label="Width">
                <input
                  className={inputClass}
                  type="number"
                  min="1"
                  step="0.1"
                  value={f.customW}
                  onChange={set("customW", false)}
                />
              </Field>
              <Field label="Height">
                <input
                  className={inputClass}
                  type="number"
                  min="1"
                  step="0.1"
                  value={f.customH}
                  onChange={set("customH", false)}
                />
              </Field>
              <Field label="Unit">
                <select
                  className={inputClass}
                  value={f.customUnit}
                  onChange={set("customUnit", false)}
                >
                  <option value="in">inches</option>
                  <option value="mm">millimetres</option>
                </select>
              </Field>
              {!customOk && (
                <p className="text-xs text-[#9b2c24] sm:col-span-3">
                  A custom page must be between{" "}
                  {options?.customSizeLimitsMm.min} and{" "}
                  {options?.customSizeLimitsMm.max} mm on each side (3 to 24
                  inches).
                </p>
              )}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Art style description"
              hint="Written for the model. Change it freely."
            >
              <input
                className={inputClass}
                required
                value={f.style}
                onChange={set("style", false)}
              />
            </Field>
            <Field label="Colours" hint="Optional">
              <input
                className={inputClass}
                value={f.palette}
                onChange={set("palette")}
                placeholder="warm woodland"
              />
            </Field>
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-display text-xl">How it runs</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="How should it run?"
              hint={
                f.mode === "guided"
                  ? "Miraboo plans the pages first and waits for your approval."
                  : "Everything runs in one go inside the budget you approve. You review the result."
              }
            >
              <select
                className={inputClass}
                value={f.mode}
                onChange={set("mode", false)}
              >
                <option value="guided">Guided: approve the plan first</option>
                <option value="automatic">Automatic</option>
              </select>
            </Field>
            <Field
              label="Spending limit (USD)"
              hint="A hard cap for this book."
            >
              <input
                className={inputClass}
                type="number"
                min="0.1"
                step="0.1"
                max="1000"
                value={f.budgetUsd}
                onChange={set("budgetUsd", false)}
              />
            </Field>
          </div>
        </Card>

        <Card className="space-y-2 bg-brand-soft">
          <h2 className="font-display text-xl">Before you create it</h2>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Type</dt>
              <dd className="font-semibold">
                {category?.name ?? "Let Miraboo choose"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Page size</dt>
              <dd className="font-semibold">
                {f.pageSize === "CUSTOM"
                  ? `${f.customW} x ${f.customH} ${f.customUnit}`
                  : (options?.pageSizes?.find((s) => s.key === f.pageSize)
                      ?.label ?? f.pageSize)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Pages in the PDF</dt>
              <dd className="font-semibold">{f.totalPages}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Pictures to draw</dt>
              <dd className="font-semibold">
                {estimate.data ? `up to ${estimate.data.imageCalls}` : "…"}
              </dd>
            </div>
            <div className="flex justify-between gap-3 sm:col-span-2">
              <dt className="text-muted">Estimated cost to make it</dt>
              <dd className="font-semibold">
                {!estimate.data
                  ? "…"
                  : priced
                    ? `about ${usd(estimate.data.generateUsd)} (up to ${usd(estimate.data.withRetriesUsd)} if some pictures are redrawn)`
                    : "free in demo mode"}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-muted">
            Creating the book costs nothing. You approve this estimate again
            before anything is made.
          </p>
          {overLimit && (
            <p className="text-xs font-semibold text-[#9b2c24]">
              Your spending limit is below the estimate. Raise it or lower the
              page count, or generation will stop at the limit.
            </p>
          )}
          {estimate.error && (
            <ul className="list-disc pl-5 text-xs text-[#9b2c24]">
              {problemLines(estimate.error).map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
        </Card>

        <ErrorNote error={create.error} />
        {Array.isArray(fieldErrors) && (
          <ul className="list-disc pl-5 text-sm text-[#9b2c24]">
            {fieldErrors.map((d, i) => (
              <li key={i}>
                {d.path}: {d.message}
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-3 pb-8">
          <Link href="/">
            <Button type="button" variant="ghost">
              Cancel
            </Button>
          </Link>
          <Button
            type="submit"
            busy={create.isPending}
            disabled={!customOk || estimate.error?.status === 422}
          >
            Create book
          </Button>
        </div>
      </form>
    </div>
  );
}

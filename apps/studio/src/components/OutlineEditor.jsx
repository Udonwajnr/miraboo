"use client";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Button, ErrorNote, inputClass } from "@/components/ui";

import { PAGE_TYPES, pageTypeName as name, movePage } from "@/lib/outline";

/** Edit the plan before any money is spent on writing or drawing. The page count stays fixed. */
export default function OutlineEditor({ bookId, blueprint, onSaved, onCancel }) {
  const [draft, setDraft] = useState(blueprint);
  const save = useMutation({
    mutationFn: () => api(`/books/${bookId}/outline`, { method: "PATCH", body: { blueprint: draft } }),
    onSuccess: onSaved,
  });
  const setPage = (i, fields) => setDraft((d) => ({ ...d, pages: d.pages.map((p, n) => (n === i ? { ...p, ...fields } : p)) }));
  const problems = save.error ? [save.error.message, ...(save.error.details ?? []).map((d) => d.message).filter((m) => m !== save.error.message)] : [];

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-line bg-white p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-xs text-muted">Title
          <input className={`${inputClass} mt-0.5`} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </label>
        <label className="block text-xs text-muted">Art style
          <input className={`${inputClass} mt-0.5`} value={draft.visualStyle} onChange={(e) => setDraft({ ...draft, visualStyle: e.target.value })} />
        </label>
      </div>
      <label className="block text-xs text-muted">Summary
        <textarea rows={2} className={`${inputClass} mt-0.5`} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} />
      </label>

      <ol className="space-y-2">
        {draft.pages.map((p, i) => (
          <li key={p.id} className="rounded-xl border border-line p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-6 text-sm font-semibold">{p.order}</span>
              <select aria-label={`Type of page ${p.order}`} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm" value={p.type} onChange={(e) => setPage(i, { type: e.target.value })}>
                {PAGE_TYPES.map((t) => <option key={t} value={t}>{name(t)}</option>)}
              </select>
              <input aria-label={`What happens on page ${p.order}`} className={`${inputClass} min-w-48 flex-1 !py-1.5`} value={p.intent} onChange={(e) => setPage(i, { intent: e.target.value })} />
              <Button variant="ghost" className="!px-2.5 !py-1" aria-label={`Move page ${p.order} up`} disabled={i === 0} onClick={() => setDraft({ ...draft, pages: movePage(draft.pages, i, i - 1) })}>Up</Button>
              <Button variant="ghost" className="!px-2.5 !py-1" aria-label={`Move page ${p.order} down`} disabled={i === draft.pages.length - 1} onClick={() => setDraft({ ...draft, pages: movePage(draft.pages, i, i + 1) })}>Down</Button>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-muted">Picture and goal</summary>
              <label className="mt-2 block text-xs text-muted">Picture brief
                <textarea rows={2} className={`${inputClass} mt-0.5`} value={p.artBrief} onChange={(e) => setPage(i, { artBrief: e.target.value })} />
              </label>
              <label className="mt-2 block text-xs text-muted">What the child learns or does
                <input className={`${inputClass} mt-0.5`} value={p.objective} onChange={(e) => setPage(i, { objective: e.target.value })} />
              </label>
            </details>
          </li>
        ))}
      </ol>

      <p className="text-xs text-muted">The number of pages is fixed by the book's setup, so you can change, reorder and retype pages but not add or remove them. The first page must be the front cover and the last the back cover.</p>
      {problems.length > 0 && (
        <div role="alert" className="rounded-xl bg-coral-soft px-4 py-3 text-sm text-[#9b2c24]">{problems.map((m, i) => <p key={i}>{m}</p>)}</div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button onClick={() => save.mutate()} busy={save.isPending}>Save the plan</Button>
      </div>
    </div>
  );
}

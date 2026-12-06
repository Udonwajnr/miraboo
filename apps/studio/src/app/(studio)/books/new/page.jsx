"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Button, Card, ErrorNote, Field, inputClass } from "@/components/ui";

const SIZES = [["A4", "A4 (210 x 297 mm)"], ["LETTER", "US Letter"], ["SQUARE", "Square"], ["LANDSCAPE", "Landscape"]];

export default function NewBookPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api("/categories"), staleTime: Infinity });
  const [f, setF] = useState({ prompt: "", title: "", category: "AUTO", ageMin: 4, ageMax: 7, totalPages: 24, pageSize: "A4", mode: "guided", style: "soft watercolour", palette: "", budgetUsd: 5 });
  const set = (key) => (e) => setF((s) => ({ ...s, [key]: e.target.value }));

  const create = useMutation({
    mutationFn: () => api("/books", {
      method: "POST",
      body: {
        prompt: f.prompt.trim(),
        ...(f.title.trim() ? { title: f.title.trim() } : {}),
        category: f.category,
        ageMin: Number(f.ageMin),
        ageMax: Number(f.ageMax),
        totalPages: Number(f.totalPages),
        pageSize: f.pageSize,
        mode: f.mode,
        artDirection: { style: f.style.trim(), ...(f.palette.trim() ? { palette: f.palette.trim() } : {}) },
        budgetUsd: Number(f.budgetUsd),
      },
    }),
    onSuccess: (book) => {
      queryClient.invalidateQueries({ queryKey: ["books"] });
      router.push(`/books/${book.id}`);
    },
  });

  const fieldErrors = create.error?.details;
  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/" className="text-sm text-muted hover:text-ink">Back to books</Link>
      <h1 className="mb-1 mt-2 font-display text-3xl">New book</h1>
      <p className="mb-6 text-sm text-muted">Nothing is spent yet. You will see the cost and approve it before any model is called.</p>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-5">
          <Field label="What is the book about?" hint="A sentence or two is enough. Miraboo plans the pages from this.">
            <textarea className={`${inputClass} min-h-28`} required minLength={5} value={f.prompt} onChange={set("prompt")} placeholder="A little rabbit learns to be brave at bedtime" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" hint="Optional. Leave empty to let Miraboo suggest one."><input className={inputClass} value={f.title} onChange={set("title")} /></Field>
            <Field label="Type of book">
              <select className={inputClass} value={f.category} onChange={set("category")}>
                <option value="AUTO">Let Miraboo choose</option>
                {categories.data?.filter((c) => c.enabled).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Age from"><input className={inputClass} type="number" min="0" max="99" value={f.ageMin} onChange={set("ageMin")} /></Field>
            <Field label="Age to"><input className={inputClass} type="number" min="0" max="99" value={f.ageMax} onChange={set("ageMax")} /></Field>
            <Field label="Pages" hint="Covers included"><input className={inputClass} type="number" min="2" max="300" value={f.totalPages} onChange={set("totalPages")} /></Field>
            <Field label="Page size"><select className={inputClass} value={f.pageSize} onChange={set("pageSize")}>{SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Art style"><input className={inputClass} required value={f.style} onChange={set("style")} /></Field>
            <Field label="Colours" hint="Optional"><input className={inputClass} value={f.palette} onChange={set("palette")} placeholder="warm woodland" /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="How should it run?" hint={f.mode === "guided" ? "Miraboo plans the pages first and waits for your approval." : "Everything runs in one go. You review the result."}>
              <select className={inputClass} value={f.mode} onChange={set("mode")}><option value="guided">Guided: approve the plan first</option><option value="automatic">Automatic</option></select>
            </Field>
            <Field label="Spending limit (USD)" hint="A hard cap for this book."><input className={inputClass} type="number" min="0.1" step="0.1" max="1000" value={f.budgetUsd} onChange={set("budgetUsd")} /></Field>
          </div>
          <ErrorNote error={create.error} />
          {Array.isArray(fieldErrors) && <ul className="list-disc pl-5 text-sm text-[#9b2c24]">{fieldErrors.map((d, i) => <li key={i}>{d.path}: {d.message}</li>)}</ul>}
          <div className="flex justify-end gap-3"><Link href="/"><Button type="button" variant="ghost">Cancel</Button></Link><Button type="submit" busy={create.isPending}>Create book</Button></div>
        </form>
      </Card>
    </div>
  );
}

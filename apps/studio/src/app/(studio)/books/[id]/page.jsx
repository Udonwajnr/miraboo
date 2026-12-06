"use client";
import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge, ErrorNote, Spinner, STATUS_LABEL, STATUS_TONE, cx } from "@/components/ui";
import MakePanel, { isActive } from "@/components/MakePanel";
import PagesPanel from "@/components/PagesPanel";
import { QualityPanel, FilesPanel, CostPanel, BriefPanel } from "@/components/Panels";

const TABS = [["pages", "Pages"], ["quality", "Quality"], ["files", "Files"], ["cost", "Cost"], ["brief", "Brief"]];

export default function BookPage({ params }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("pages");

  const book = useQuery({ queryKey: ["book", id], queryFn: () => api(`/books/${id}`), refetchInterval: (q) => (q.state.data?.status === "GENERATING" ? 1500 : false) });
  const jobs = useQuery({ queryKey: ["jobs", id], queryFn: () => api(`/books/${id}/jobs`), refetchInterval: (q) => (isActive(q.state.data?.[0]) || book.data?.status === "GENERATING" ? 1500 : false) });
  const working = book.data?.status === "GENERATING" || isActive(jobs.data?.[0]);
  const pages = useQuery({ queryKey: ["pages", id], queryFn: () => api(`/books/${id}/pages`), refetchInterval: working ? 3000 : false });

  // When a run ends, everything that run produced is refreshed once.
  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) ["book", "jobs", "pages", "quality", "exports", "usage", "outline", "estimate"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k, id] }));
    wasWorking.current = working;
  }, [working, id, queryClient]);

  if (book.isPending) return <div className="py-20 text-center text-brand"><Spinner className="mx-auto h-8 w-8" /></div>;
  if (book.error) return <div className="mx-auto max-w-md py-16 text-center"><ErrorNote error={book.error} /><Link href="/" className="mt-4 inline-block text-sm text-brand-dark underline">Back to books</Link></div>;
  const b = book.data;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/" className="text-sm text-muted hover:text-ink">Back to books</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl">{b.title}</h1>
          <Badge tone={STATUS_TONE[b.status]}>{STATUS_LABEL[b.status] ?? b.status}</Badge>
        </div>
        <p className="mt-1 max-w-3xl text-sm text-muted">{b.brief.prompt}</p>
      </div>

      {jobs.data && <MakePanel book={b} jobs={jobs.data} />}

      <div>
        <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
          {TABS.map(([key, name]) => (
            <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={cx("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold", tab === key ? "border-brand text-brand-dark" : "border-transparent text-muted hover:text-ink")}>{name}</button>
          ))}
        </div>
        {tab === "pages" && <PagesPanel bookId={id} pages={pages.data} generating={working} />}
        {tab === "quality" && <QualityPanel bookId={id} />}
        {tab === "files" && <FilesPanel book={b} />}
        {tab === "cost" && <CostPanel book={b} />}
        {tab === "brief" && <BriefPanel book={b} />}
      </div>
    </div>
  );
}

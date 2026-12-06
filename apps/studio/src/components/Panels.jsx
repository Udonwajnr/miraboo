"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, kb, usd, when } from "@/lib/api";
import { Badge, Button, Card, Empty, ErrorNote } from "@/components/ui";

const TONE = { CRITICAL: "bad", WARNING: "warn", INFO: "info" };
const SEVERITY_LABEL = { CRITICAL: "Fix before printing", WARNING: "Take a look", INFO: "Reminder" };

const CODE_LABEL = {
  LOW_RESOLUTION: "Picture resolution too low for print",
  BELOW_TARGET_DPI: "Picture resolution below the 300 dpi target",
  HEAVY_CROP: "Picture cropped heavily",
  TEXT_OVERFLOW: "Text does not fit its box",
  TEXT_OVERFLOW_RENDERED: "Text overflows when drawn with real fonts",
  SAFE_MARGIN: "Text too close to the page edge",
  MISSING_ART: "Page has no picture",
  ASSET_MISSING: "Picture file cannot be found",
  ASSET_REJECTED: "Picture was rejected in review",
  PAGE_COUNT: "Wrong number of pages",
  PAGE_ORDER: "Pages out of order",
  SCENE_INVALID: "Page layout is not valid",
  EMPTY_PAGE: "Empty page",
  EXERCISE_INVALID: "Exercise did not pass its check",
  EXERCISE_PLACEHOLDER: "Exercise still a placeholder",
  HUMAN_REVIEW_REQUIRED: "Needs a person to look",
};

function IssueGroup({ code, items }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 4);
  return (
    <div className="py-3">
      <p className="text-sm font-semibold">{CODE_LABEL[code] ?? code} <span className="font-normal text-muted">({items.length})</span></p>
      <ul className="mt-1.5 space-y-1">
        {shown.map((i, n) => (
          <li key={n} className="flex items-start gap-3 text-sm text-muted">
            <Badge>{i.pageId ?? "book"}</Badge>
            <span>{i.message}</span>
          </li>
        ))}
      </ul>
      {items.length > 4 && <button className="mt-2 text-sm font-semibold text-brand-dark hover:underline" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}
    </div>
  );
}

export function QualityPanel({ bookId }) {
  const report = useQuery({ queryKey: ["quality", bookId], queryFn: () => api(`/books/${bookId}/quality`) });
  if (report.error?.status === 404) return <Empty title="No quality report yet">It is written automatically at the end of a run, before the draft PDF.</Empty>;
  if (!report.data) return null;
  const { summary, issues } = report.data;
  const groups = ["CRITICAL", "WARNING", "INFO"].map((sev) => {
    const list = issues.filter((i) => i.severity === sev);
    const byCode = [...new Set(list.map((i) => i.code))].map((code) => [code, list.filter((i) => i.code === code)]);
    return [sev, list.length, byCode];
  }).filter(([, count]) => count);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Print ready", summary.printReady ? "Yes" : "Not yet", summary.printReady ? "text-brand-dark" : "text-[#9b2c24]"], ["Must fix", summary.critical, ""], ["To look at", summary.warnings, ""], ["Pages", summary.pages, ""]].map(([name, value, color]) => (
          <Card key={name} className="!p-4"><p className="text-xs text-muted">{name}</p><p className={`font-display text-2xl ${color}`}>{value}</p></Card>
        ))}
      </div>
      <p className="text-sm text-muted">These checks are automatic. A person still has to look at every page before a book is published.</p>
      {groups.map(([sev, count, byCode]) => (
        <Card key={sev}>
          <h3 className="flex items-center gap-2 font-display text-lg">{SEVERITY_LABEL[sev]} <Badge tone={TONE[sev]}>{count}</Badge></h3>
          <div className="divide-y divide-line">{byCode.map(([code, items]) => <IssueGroup key={code} code={code} items={items} />)}</div>
        </Card>
      ))}
    </div>
  );
}

export function FilesPanel({ book }) {
  const bookId = book.id;
  const queryClient = useQueryClient();
  const files = useQuery({ queryKey: ["exports", bookId], queryFn: () => api(`/books/${bookId}/exports`) });
  const rebuild = useMutation({
    mutationFn: () => api(`/books/${bookId}/rebuild`, { method: "POST", body: {} }),
    onSuccess: () => ["book", "jobs"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k, bookId] })),
  });
  const hasPages = book.status === "EDITING" || book.status === "APPROVED";
  return (
    <div className="space-y-4">
      {hasPages && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-sm text-muted">After you edit pages, make a new draft PDF to see them printed. It is free and takes a few seconds. It also checks the text again with the real fonts.</p>
          <Button variant="soft" busy={rebuild.isPending} onClick={() => rebuild.mutate()}>Make a new draft PDF</Button>
        </Card>
      )}
      <ErrorNote error={rebuild.error} />
      {!files.data?.length ? <Empty title="No files yet">The draft PDF is made at the end of a run.</Empty> : (
        <ul className="space-y-3">
          {files.data.map((f, i) => (
            <Card key={f.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-display text-lg">Draft PDF <Badge tone="warn">watermarked draft</Badge> {i === 0 && files.data.length > 1 && <Badge tone="good">newest</Badge>}</p>
                  <p className="text-sm text-muted">{f.pageCount} pages · {kb(f.sizeBytes)} · made {when(f.createdAt)}</p>
                </div>
                <a href={f.fileUrl} target="_blank" rel="noreferrer" className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">Open PDF</a>
              </div>
              {f.notes.length > 0 && <ul className="mt-3 list-disc pl-5 text-sm text-[#7a5a00]">{f.notes.map((n, j) => <li key={j}>{n}</li>)}</ul>}
            </Card>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CostPanel({ book }) {
  const usage = useQuery({ queryKey: ["usage", book.id], queryFn: () => api(`/books/${book.id}/usage`) });
  const { limitUsd, spentUsd, reservedUsd } = book.budget;
  const pct = (n) => `${Math.min(100, (n / limitUsd) * 100)}%`;
  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-display text-2xl">{usd(spentUsd)} <span className="text-base text-muted">spent of {usd(limitUsd)}</span></p>{reservedUsd > 0 && <p className="text-sm text-muted">{usd(reservedUsd)} held for the current run</p>}</div>
        <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-ink/10"><div className="bg-brand" style={{ width: pct(spentUsd) }} /><div className="bg-sun" style={{ width: pct(reservedUsd) }} /></div>
      </Card>
      {!usage.data?.length ? <Empty title="No model calls yet">Every call Miraboo makes is listed here with its cost.</Empty> : (
        <Card className="overflow-x-auto !p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-muted"><tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Stage</th><th className="px-4 py-2">What</th><th className="px-4 py-2">Model</th><th className="px-4 py-2 text-right">Cost</th></tr></thead>
            <tbody className="divide-y divide-line">
              {usage.data.map((u, i) => (
                <tr key={i}><td className="px-4 py-2 text-muted">{when(u.at)}</td><td className="px-4 py-2">{u.stage}</td><td className="px-4 py-2">{u.task}{!u.ok && <span className="ml-2"><Badge tone="bad">failed</Badge></span>}</td><td className="px-4 py-2 text-muted">{u.model}</td><td className="px-4 py-2 text-right">{usd(u.costUsd)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

export function BriefPanel({ book }) {
  const b = book.brief;
  const rows = [["Idea", b.prompt], ["Type", book.categoryKey ?? b.category], ["Ages", `${b.ageMin} to ${b.ageMax}`], ["Pages", b.totalPages], ["Page size", b.pageSize], ["Art style", `${b.artDirection.style}${b.artDirection.palette ? `, ${b.artDirection.palette}` : ""}`], ["Mode", b.mode === "guided" ? "Guided: approve the plan first" : "Automatic"], ["Revision", book.currentRevision]];
  return (
    <Card>
      <dl className="divide-y divide-line text-sm">
        {rows.map(([k, v]) => <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr]"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </Card>
  );
}

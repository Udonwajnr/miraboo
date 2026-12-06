"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, elapsed, usd } from "@/lib/api";
import { Badge, Button, Card, ErrorNote, Spinner } from "@/components/ui";
import OutlineEditor from "@/components/OutlineEditor";

const ALL_STAGES = ["INTERPRET", "BLUEPRINT", "MANUSCRIPT", "ART_BIBLE", "ASSETS", "COMPOSE", "PREFLIGHT", "DRAFT_PDF"];
const STAGE_LABEL = {
  INTERPRET: "Understanding the idea",
  BLUEPRINT: "Planning the pages",
  MANUSCRIPT: "Writing the text",
  ART_BIBLE: "Designing the look",
  ASSETS: "Drawing the pictures",
  COMPOSE: "Laying out the pages",
  PREFLIGHT: "Checking quality",
  DRAFT_PDF: "Making the draft PDF",
};
const ACTIVE = new Set(["QUEUED", "RUNNING"]);
export const isActive = (job) => Boolean(job && ACTIVE.has(job.state));

/** Stages a job covers. An outline job plans only; a generate job may skip planning if the plan was approved. */
function stagesOf(job) {
  if (job.kind === "outline") return ALL_STAGES.slice(0, 2);
  return ALL_STAGES.slice(ALL_STAGES.length - (job.progress?.total ?? ALL_STAGES.length));
}

const HINT = {
  INTERPRET: "Reading your idea. A few seconds.",
  BLUEPRINT: "Planning every page. Usually 20 to 60 seconds.",
  MANUSCRIPT: "Writing the words for each page. Usually under two minutes.",
  ART_BIBLE: "Deciding how the characters and scenes look. Under a minute.",
  ASSETS: "Drawing the pictures, one at a time. This is the slow part: roughly 10 to 30 seconds per picture.",
  COMPOSE: "Laying out the pages. A few seconds.",
  PREFLIGHT: "Checking quality. A few seconds.",
  DRAFT_PDF: "Making the draft PDF. About 10 to 30 seconds.",
};

function JobProgress({ job, spentUsd }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const queryClient = useQueryClient();
  const detail = useQuery({ queryKey: ["job", job.id], queryFn: () => api(`/jobs/${job.id}`), refetchInterval: isActive(job) ? 1500 : false });
  const cancel = useMutation({ mutationFn: () => api(`/jobs/${job.id}/cancel`, { method: "POST" }), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["jobs", job.bookId] }) });
  const steps = new Map((detail.data?.steps ?? []).map((s) => [s.stage, s]));
  const stages = stagesOf(job);
  const done = job.progress?.done ?? 0;
  const total = job.progress?.total || stages.length;

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-xl">{job.kind === "outline" ? "Planning the pages" : job.kind === "rebuild" ? "Rebuilding the PDF" : "Making your book"}</h2>
        <Badge tone="info">{job.cancelRequested ? "Stopping after this step" : job.state === "QUEUED" ? "Waiting to start" : "Working"}</Badge>
      </div>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${Math.max(4, (done / total) * 100)}%` }} />
      </div>
      <p className="mb-3 text-sm text-muted">Running for <strong className="text-ink">{elapsed(job.createdAt, now)}</strong>{spentUsd > 0 && <> · <strong className="text-ink">{usd(spentUsd)}</strong> spent so far</>}</p>
      <ol className="space-y-2">
        {stages.map((stage) => {
          const state = steps.get(stage)?.state;
          const current = job.stage === stage;
          const finished = state === "SUCCEEDED";
          return (
            <li key={stage} className="flex items-center gap-3 text-sm">
              <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${finished ? "bg-brand text-white" : current ? "bg-sky/30 text-[#245a86]" : "bg-ink/5 text-muted"}`}>
                {finished ? "✓" : current ? <Spinner className="h-3.5 w-3.5" /> : ""}
              </span>
              <span className={finished ? "text-ink" : current ? "font-semibold" : "text-muted"}>{STAGE_LABEL[stage]}</span>
              {steps.get(stage)?.attempts > 1 && <span className="text-xs text-muted">attempt {steps.get(stage).attempts}</span>}
              {stage === "ASSETS" && steps.get(stage)?.picturesDrawn > 0 && <span className="text-xs text-muted">{steps.get(stage).picturesDrawn} page picture{steps.get(stage).picturesDrawn === 1 ? "" : "s"} drawn</span>}
            </li>
          );
        })}
      </ol>
      {job.stage && <p className="mt-4 rounded-xl bg-cream px-3 py-2 text-sm text-muted">{HINT[job.stage]}</p>}
      {(() => {
        const current = steps.get(job.stage);
        const trouble = current?.error?.message;
        const slow = (now - new Date(job.createdAt).getTime()) > 4 * 60_000 && job.stage && ["INTERPRET", "BLUEPRINT", "COMPOSE", "PREFLIGHT"].includes(job.stage);
        return (
          <>
            {trouble && <p role="status" className="mt-2 rounded-xl bg-sun/25 px-3 py-2 text-sm">The last try hit a problem and Miraboo is trying again: {trouble}</p>}
            {slow && !trouble && <p className="mt-2 rounded-xl bg-sun/25 px-3 py-2 text-sm">This step is taking longer than usual. Look at the terminal running the worker: any error shows there. You can also cancel and start again.</p>}
          </>
        );
      })()}
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" className="!py-1.5" onClick={() => cancel.mutate()} busy={cancel.isPending} disabled={job.cancelRequested}>Cancel</Button>
      </div>
    </Card>
  );
}

function FailedJob({ job, bookId }) {
  const queryClient = useQueryClient();
  const retry = useMutation({ mutationFn: () => api(`/jobs/${job.id}/retry`, { method: "POST" }), onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["jobs", bookId] }); queryClient.invalidateQueries({ queryKey: ["book", bookId] }); } });
  return (
    <Card className="border-coral/50 bg-coral-soft/40">
      <h2 className="font-display text-xl">That run stopped</h2>
      <p className="mt-1 text-sm">{job.error?.message ?? "Something went wrong."}</p>
      {job.error?.stage && <p className="mt-1 text-xs text-muted">It stopped at: {STAGE_LABEL[job.error.stage] ?? job.error.stage}. Finished steps are kept, so a retry does not pay for them again.</p>}
      <ErrorNote error={retry.error} />
      <div className="mt-3"><Button variant="soft" onClick={() => retry.mutate()} busy={retry.isPending} disabled={job.retryCount >= 3}>Retry</Button>{job.retryCount >= 3 && <span className="ml-3 text-xs text-muted">Retried three times already.</span>}</div>
    </Card>
  );
}

function Outline({ outline }) {
  return (
    <div className="mt-4 max-h-80 overflow-y-auto rounded-xl border border-line bg-white">
      <div className="border-b border-line px-4 py-3">
        <p className="font-display text-lg">{outline.blueprint.title}</p>
        <p className="text-sm text-muted">{outline.blueprint.summary}</p>
      </div>
      <ol className="divide-y divide-line">
        {outline.blueprint.pages.map((p) => (
          <li key={p.id} className="flex gap-3 px-4 py-2.5 text-sm">
            <span className="w-7 shrink-0 text-muted">{p.order}</span>
            <span className="w-28 shrink-0"><Badge>{p.type.replaceAll("_", " ").toLowerCase()}</Badge></span>
            <span>{p.intent}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The one place a person starts paid work. It always shows the cost and asks for approval first. */
export default function MakePanel({ book, jobs }) {
  const queryClient = useQueryClient();
  const [approved, setApproved] = useState(false);
  const [reopened, setReopened] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [acknowledge, setAcknowledge] = useState(false);
  const latest = jobs[0];
  const outline = useQuery({ queryKey: ["outline", book.id], queryFn: () => api(`/books/${book.id}/outline`), enabled: book.status !== "GENERATING" || !isActive(latest) });
  const estimate = useQuery({ queryKey: ["estimate", book.id, book.currentRevision], queryFn: () => api(`/books/${book.id}/estimate`) });

  const refresh = () => ["book", "jobs", "outline", "pages", "estimate"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k, book.id] }));
  const start = useMutation({
    mutationFn: (path) => api(`/books/${book.id}${path}`, { method: "POST", body: { approveBudget: true } }),
    onSuccess: () => { setApproved(false); refresh(); },
  });
  const approveBook = useMutation({
    mutationFn: () => api(`/books/${book.id}/approve`, { method: "POST", body: { acknowledgeIssues: acknowledge } }),
    onSuccess: () => { setAcknowledge(false); refresh(); },
  });
  const planSaved = () => { setEditingPlan(false); refresh(); };
  const approveOutline = useMutation({ mutationFn: () => api(`/books/${book.id}/outline/approve`, { method: "POST", body: {} }), onSuccess: refresh });

  if (isActive(latest)) return <JobProgress job={latest} spentUsd={book.budget?.spentUsd} />;

  const plan = outline.data;
  const guided = book.brief.mode === "guided";
  const planReady = Boolean(plan?.upToDate);
  const needsPlan = guided && !planReady;
  const needsApproval = guided && planReady && !plan.approved;
  const cost = needsPlan ? estimate.data?.outlineUsd : estimate.data?.generateUsd;
  const action = needsPlan ? { path: "/outline", label: "Plan the pages" } : { path: "/generate", label: book.status === "EDITING" ? "Make it again" : "Make the book" };
  const tooPricey = estimate.data && cost > estimate.data.remainingUsd;

  // Once a draft exists, the pages matter more than the controls: fold the panel away.
  if ((book.status === "EDITING" || book.status === "APPROVED") && !reopened) {
    const blocked = approveBook.error?.code === "ISSUES_NOT_ACKNOWLEDGED";
    return (
      <Card className="space-y-3 !py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-brand-dark">
            {book.status === "APPROVED"
              ? <><strong>Approved.</strong> Any change to a page takes the approval back, so approve again when you are done.</>
              : <><strong>Your draft is ready.</strong> Open a page to edit it, check the quality report, then approve the book.</>}
          </p>
          <div className="flex gap-2">
            {book.status === "EDITING" && <Button className="!py-1.5" busy={approveBook.isPending} disabled={blocked && !acknowledge} onClick={() => approveBook.mutate()}>{blocked ? "Approve anyway" : "Approve the book"}</Button>}
            <Button variant="ghost" className="!py-1.5" onClick={() => setReopened(true)}>Make it again</Button>
          </div>
        </div>
        {blocked && (
          <div className="rounded-xl bg-sun/25 p-3 text-sm">
            <p>{approveBook.error.message}</p>
            <label className="mt-2 flex items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-[#2c9b76]" checked={acknowledge} onChange={(e) => setAcknowledge(e.target.checked)} /><span>I have read the quality report and want to approve anyway.</span></label>
          </div>
        )}
        {approveBook.error && !blocked && <ErrorNote error={approveBook.error} />}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {latest?.state === "FAILED" && book.status !== "EDITING" && <FailedJob job={latest} bookId={book.id} />}
      <Card>
        <h2 className="font-display text-xl">{needsPlan ? "Step 1: plan the pages" : needsApproval ? "Step 2: approve the plan" : "Make the book"}</h2>
        <p className="mt-1 text-sm text-muted">
          {needsPlan && "Miraboo drafts the page list first. It is cheap, and nothing is drawn until you approve it."}
          {needsApproval && "Read the plan and change anything you like. When it looks right, approve it."}
          {(book.status === "EDITING" || book.status === "APPROVED") && !needsPlan && !needsApproval && " Making it again replaces the pages, including any edits you made by hand."}
          {!needsPlan && !needsApproval && (guided ? "The plan is approved. Now Miraboo writes the text, draws the pictures, lays out the pages and checks them." : "Miraboo plans, writes, draws, lays out and checks the pages in one run.")}
        </p>

        {planReady && editingPlan && <OutlineEditor bookId={book.id} blueprint={plan.blueprint} onSaved={planSaved} onCancel={() => setEditingPlan(false)} />}
        {planReady && !editingPlan && (plan.approved
          ? <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-brand-dark">View the approved plan</summary><Outline outline={plan} /><div className="mt-2 flex justify-end">{guided && <Button variant="ghost" className="!py-1.5" onClick={() => setEditingPlan(true)}>Edit the plan (it will need approving again)</Button>}</div></details>
          : <><Outline outline={plan} /><div className="mt-2 flex justify-end">{guided && <Button variant="ghost" className="!py-1.5" onClick={() => setEditingPlan(true)}>Edit the plan</Button>}</div></>)}

        {editingPlan ? null : needsApproval ? (
          <div className="mt-4 flex justify-end"><Button onClick={() => approveOutline.mutate()} busy={approveOutline.isPending}>Approve the plan</Button></div>
        ) : (
          <div className="mt-4 rounded-xl bg-cream p-4">
            {estimate.data && (
              <p className="text-sm">
                {estimate.data.priced
                  ? <>This step is estimated at <strong>{usd(cost)}</strong>. You have <strong>{usd(estimate.data.remainingUsd)}</strong> left of {usd(estimate.data.limitUsd)}.</>
                  : <>Demo mode: this step makes no paid calls and costs <strong>$0</strong>.</>}
              </p>
            )}
            {tooPricey && <p className="mt-2 text-sm text-[#9b2c24]">That is more than the budget left. Raise the limit on a new book or make the book smaller.</p>}
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[#2c9b76]" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
              <span>I approve spending up to this amount on this step.</span>
            </label>
            <ErrorNote error={start.error} />
            <div className="mt-3 flex justify-end"><Button onClick={() => start.mutate(action.path)} busy={start.isPending} disabled={!approved || tooPricey || !estimate.data}>{action.label}</Button></div>
          </div>
        )}
        <ErrorNote error={approveOutline.error} />
      </Card>
    </div>
  );
}

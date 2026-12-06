"use client";
import { useEffect, useState } from "react";
import { Badge, Button, Empty } from "@/components/ui";
import SceneView from "@/components/SceneView";
import Link from "next/link";

const label = (type) => type.replaceAll("_", " ").toLowerCase();

function Viewer({ bookId, pages, index, onIndex, onClose, canEdit }) {
  const page = pages[index];
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight")
        onIndex(Math.min(pages.length - 1, index + 1));
      if (e.key === "ArrowLeft") onIndex(Math.max(0, index - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, pages.length, onIndex, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-ink/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Page ${page.order}`}
      onClick={onClose}
    >
      <div
        className="mx-auto flex w-full max-w-5xl items-center justify-between pb-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm">
          Page {page.order} of {pages.length} · {label(page.type)}
        </p>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            className="!border-white/30 !text-white"
            disabled={index === 0}
            onClick={() => onIndex(index - 1)}
          >
            Previous
          </Button>
          <Button
            variant="ghost"
            className="!border-white/30 !text-white"
            disabled={index === pages.length - 1}
            onClick={() => onIndex(index + 1)}
          >
            Next
          </Button>
          {canEdit && (
            <Link
              href={`/books/${bookId}/edit?page=${page.id}`}
              className="inline-flex items-center justify-center rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              Edit this page
            </Link>
          )}
          <Button
            variant="ghost"
            className="!border-white/30 !text-white"
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
      <div
        className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 items-start justify-center gap-6 overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full max-w-md shrink-0 shadow-2xl">
          <SceneView scene={page.scene} />
        </div>
        <aside className="hidden w-72 shrink-0 rounded-2xl bg-paper p-4 text-sm md:block">
          <p className="font-display text-lg">{label(page.type)}</p>
          {page.content?.intent && (
            <p className="mt-2 text-muted">{page.content.intent}</p>
          )}
          {page.content?.text && (
            <p className="mt-3 whitespace-pre-wrap">{page.content.text}</p>
          )}
          {page.content?.artBrief && (
            <p className="mt-3 text-xs text-muted">
              <strong>Art brief:</strong> {page.content.artBrief}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

export default function PagesPanel({ bookId, pages, generating }) {
  const [open, setOpen] = useState(null);
  if (!pages?.length)
    return (
      <Empty title="No pages yet">
        {generating
          ? "Pages appear here as they are written."
          : "Plan and make the book, and the pages will show up here."}
      </Empty>
    );
  return (
    <>
      {!generating && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-brand-soft px-4 py-3">
          <p className="text-sm">
            Click any page to edit it: move things, change words, add pictures,
            add or reorder pages.
          </p>
          <Link
            href={`/books/${bookId}/edit`}
            className="shrink-0 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Open the editor
          </Link>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {pages.map((p, i) => {
          const inner = (
            <>
              <div className="overflow-hidden rounded-lg border border-line shadow-sm transition-shadow group-hover:shadow-md">
                <SceneView scene={p.scene} />
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs text-muted">
                <span className="font-semibold text-ink">{p.order}</span>
                <Badge>{label(p.type)}</Badge>
              </div>
            </>
          );
          // While the book is being made the pages can only be looked at; afterwards a click opens the editor.
          return generating ? (
            <button
              key={p.id}
              onClick={() => setOpen(i)}
              className="group text-left"
              aria-label={`Open page ${p.order}`}
            >
              {inner}
            </button>
          ) : (
            <Link
              key={p.id}
              href={`/books/${bookId}/edit?page=${p.id}`}
              className="group text-left"
              aria-label={`Edit page ${p.order}`}
            >
              {inner}
            </Link>
          );
        })}
      </div>
      {open !== null && (
        <Viewer
          bookId={bookId}
          pages={pages}
          index={open}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          canEdit={!generating}
        />
      )}
    </>
  );
}

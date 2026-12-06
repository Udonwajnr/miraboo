"use client";
import { useState } from "react";
import SceneView from "@/components/SceneView";
import { Spinner, cx } from "@/components/ui";
import { canPlace, isCover } from "@/lib/pageRail";
import { Icon, IconButton } from "./controls";

const label = (type) => type.replaceAll("_", " ").toLowerCase();

/** The strip of pages down the left side: click to open, drag to reorder, copy and delete on the open page. */
export default function PageRail({ pages, activeId, busy, onOpen, onMove, onAdd, onCopy, onDelete }) {
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const activeIndex = pages.findIndex((p) => p.id === activeId);

  return (
    <nav aria-label="Pages" className="hidden w-36 shrink-0 flex-col border-r border-line bg-paper lg:flex">
      <ol className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {pages.map((p, i) => {
          const active = p.id === activeId;
          return (
            <li key={p.id}
              draggable={!isCover(p) && !busy}
              onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", p.id); }}
              onDragOver={(e) => { if (drag !== null && canPlace(pages, drag, i)) { e.preventDefault(); setOver(i); } }}
              onDrop={(e) => { e.preventDefault(); if (drag !== null && canPlace(pages, drag, i)) onMove(drag, i); setDrag(null); setOver(null); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
              className={cx("rounded-xl p-1.5", over === i && drag !== null && "ring-2 ring-sky", active && "bg-brand-soft")}>
              <button type="button" onClick={() => onOpen(p.id)} aria-label={`Open page ${p.order}`} aria-current={active ? "page" : undefined} className="block w-full text-left">
                <div className={cx("pointer-events-none overflow-hidden rounded-md border shadow-sm", active ? "border-brand" : "border-line")}><SceneView scene={p.scene} /></div>
                <p className="mt-1 flex items-center justify-between text-[11px] text-muted"><span className="font-semibold text-ink">{p.order}</span><span className="truncate pl-1">{label(p.type)}</span></p>
              </button>
              {active && (
                <div className="mt-1 flex items-center justify-between">
                  <IconButton icon="up" label="Move page earlier" className="!h-7 !w-7" disabled={busy || !canPlace(pages, i, i - 1)} onClick={() => onMove(i, i - 1)} />
                  <IconButton icon="down" label="Move page later" className="!h-7 !w-7" disabled={busy || !canPlace(pages, i, i + 1)} onClick={() => onMove(i, i + 1)} />
                  <IconButton icon="copy" label="Copy this page" className="!h-7 !w-7" disabled={busy || isCover(p)} onClick={() => onCopy(p.id)} />
                  <IconButton icon="trash" label="Delete this page" className="!h-7 !w-7" disabled={busy || isCover(p) || pages.length <= 2} onClick={() => onDelete(p.id, pages[i + 1]?.id ?? pages[i - 1]?.id)} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="space-y-1.5 border-t border-line p-3">
        <button type="button" disabled={busy} onClick={() => onAdd("BLANK", activeId)} className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-brand px-2 py-2 text-xs font-semibold text-brand-dark hover:bg-brand-soft disabled:opacity-50">
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <Icon name="plus" className="h-3.5 w-3.5" />} Blank page
        </button>
        <button type="button" disabled={busy} onClick={() => onAdd("PICTURE", activeId)} className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-brand px-2 py-2 text-xs font-semibold text-brand-dark hover:bg-brand-soft disabled:opacity-50">
          <Icon name="plus" className="h-3.5 w-3.5" /> Picture page
        </button>
        <p className="text-center text-[10px] text-muted">{activeIndex + 1} of {pages.length}</p>
      </div>
    </nav>
  );
}
"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, upload, usd } from "@/lib/api";
import { Badge, Button, ErrorNote, Spinner, cx } from "@/components/ui";
import SceneView from "@/components/SceneView";
import {
  HANDLES, canRedo, canUndo, commit, createHistory, findElement, isSameScene, moveBox, nearEdge,
  nudge, pxToMm, redo, removeElement, resizeBox, restack, undo, updateElement,
} from "@/lib/editor";

const label = (type) => type.replaceAll("_", " ").toLowerCase();
const HANDLE_POS = {
  nw: "left-0 top-0 cursor-nwse-resize", n: "left-1/2 top-0 cursor-ns-resize", ne: "right-0 top-0 cursor-nesw-resize",
  e: "right-0 top-1/2 cursor-ew-resize", se: "right-0 bottom-0 cursor-nwse-resize", s: "left-1/2 bottom-0 cursor-ns-resize",
  sw: "left-0 bottom-0 cursor-nesw-resize", w: "left-0 top-1/2 cursor-ew-resize",
};
const nameOf = (el) => (el.type === "text" ? `Text: ${el.text.slice(0, 22) || "(empty)"}` : el.type === "image" ? "Picture" : el.type === "vectorExercise" ? `${el.exerciseKind} exercise` : el.type === "shape" ? "Shape" : "Group");
const typing = (target) => target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");

function NumberField({ name, value, onChange, step = 1, min, max }) {
  return (
    <label className="block text-xs text-muted">
      {name}
      <input type="number" step={step} min={min} max={max} value={Number.isFinite(value) ? Math.round(value * 10) / 10 : ""} onChange={(e) => e.target.value !== "" && onChange(Number(e.target.value))} className="mt-0.5 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink" />
    </label>
  );
}

function PicturePicker({ bookId, current, onPick }) {
  const assets = useQuery({ queryKey: ["assets", bookId], queryFn: () => api(`/books/${bookId}/assets`) });
  const queryClient = useQueryClient();
  const input = useRef(null);
  const send = useMutation({
    mutationFn: (file) => upload(`/books/${bookId}/assets/upload`, file),
    onSuccess: (asset) => { queryClient.invalidateQueries({ queryKey: ["assets", bookId] }); onPick(asset.id); },
  });
  const pictures = (assets.data ?? []).filter((a) => a.kind === "PAGE_ART");
  return (
    <div>
      <p className="text-xs font-semibold text-muted">Pictures in this book</p>
      <div className="mt-1.5 grid max-h-44 grid-cols-4 gap-1.5 overflow-y-auto">
        {pictures.map((a) => (
          <button key={a.id} onClick={() => onPick(a.id)} aria-label="Use this picture" className={cx("overflow-hidden rounded-md border-2", a.id === current ? "border-brand" : "border-transparent hover:border-line")}>
            <img src={`/api/v1/assets/${a.id}/file`} alt="" className="aspect-square w-full object-cover" />
          </button>
        ))}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" data-testid="upload-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) send.mutate(f); e.target.value = ""; }} />
      <Button variant="ghost" className="mt-2 w-full !py-1.5" onClick={() => input.current?.click()} busy={send.isPending}>Upload your own picture</Button>
      <ErrorNote error={send.error} />
    </div>
  );
}

function Redraw({ bookId, pageId, dirty, onDone }) {
  const queryClient = useQueryClient();
  const estimate = useQuery({ queryKey: ["estimate-image", bookId], queryFn: () => api(`/books/${bookId}/estimate`) });
  const [ok, setOk] = useState(false);
  const redraw = useMutation({
    mutationFn: () => api(`/books/${bookId}/pages/${pageId}/redraw`, { method: "POST", body: { approveBudget: true } }),
    onSuccess: (data) => { setOk(false); ["usage", "book", "assets", "estimate"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k, bookId] })); onDone(data); },
  });
  const cost = estimate.data?.imageUsd;
  return (
    <div className="rounded-xl bg-cream p-3">
      <p className="text-xs font-semibold text-muted">Draw it again</p>
      <p className="mt-1 text-xs text-muted">{estimate.data?.priced ? <>About <strong className="text-ink">{usd(cost)}</strong> for one new picture. The text and layout stay.</> : "Demo mode: free."}</p>
      {dirty && <p className="mt-1 text-xs text-[#7a5a00]">Save your changes first.</p>}
      <label className="mt-2 flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5 accent-[#2c9b76]" checked={ok} onChange={(e) => setOk(e.target.checked)} /> <span>I approve this cost.</span></label>
      <Button variant="soft" className="mt-2 w-full !py-1.5" disabled={!ok || dirty} busy={redraw.isPending} onClick={() => redraw.mutate()}>Draw this picture again</Button>
      <ErrorNote error={redraw.error} />
    </div>
  );
}

/** The editing screen for one page: drag, resize, retype, swap pictures, save. */
export default function PageEditor({ bookId, pages, index, onIndex, onClose }) {
  const page = pages[index];
  const queryClient = useQueryClient();
  const canvas = useRef(null);
  const drag = useRef(null);
  const [history, setHistory] = useState(() => createHistory(page.scene));
  const [live, setLive] = useState(null);
  const [selected, setSelected] = useState(null);
  const scene = live ?? history.present;
  const dirty = !isSameScene(history.present, page.scene);
  const el = selected ? findElement(scene, selected) : null;
  const report = useQuery({ queryKey: ["quality", bookId], queryFn: () => api(`/books/${bookId}/quality`), retry: false });
  const findings = (report.data?.issues ?? []).filter((i) => i.pageId === page.id && i.severity !== "INFO");

  // A different page replaces the working copy. A changed page from the server (a redrawn picture, a reset)
  // replaces it only when there is nothing unsaved, so a save never wipes the undo trail.
  const synced = useRef({ id: page.id, scene: page.scene });
  useEffect(() => {
    const prev = synced.current;
    synced.current = { id: page.id, scene: page.scene };
    if (prev.id !== page.id) { setSelected(null); setLive(null); setHistory(createHistory(page.scene)); return; }
    if (prev.scene !== page.scene) setHistory((h) => (isSameScene(h.present, page.scene) || !isSameScene(h.present, prev.scene) ? h : createHistory(page.scene)));
  }, [page.id, page.scene]);

  const change = useCallback((next, key) => setHistory((h) => commit(h, next, { key })), []);
  const patch = (id, fields, key) => change(updateElement(history.present, id, fields), key && `${key}-${id}`);

  const save = useMutation({
    mutationFn: () => api(`/books/${bookId}/pages/${page.id}`, { method: "PATCH", body: { scene: history.present } }),
    onSuccess: (data) => {
      queryClient.setQueryData(["pages", bookId], (old) => old?.map((p) => (p.id === data.page.id ? data.page : p)));
      ["quality", "book", "exports"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k, bookId] }));
    },
  });
  const relayout = useMutation({
    mutationFn: () => api(`/books/${bookId}/pages/${page.id}/relayout`, { method: "POST", body: {} }),
    onSuccess: (data) => {
      queryClient.setQueryData(["pages", bookId], (old) => old?.map((p) => (p.id === data.page.id ? data.page : p)));
      ["quality", "book"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k, bookId] }));
      setHistory(createHistory(data.page.scene)); setSelected(null);
    },
  });
  const redrawn = (data) => {
    queryClient.setQueryData(["pages", bookId], (old) => old?.map((p) => (p.id === data.page.id ? data.page : p)));
    ["quality", "book"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k, bookId] }));
    setHistory(createHistory(data.page.scene));
  };

  const saveAnd = async (then) => {
    if (dirty) { try { await save.mutateAsync(); } catch { return; } }
    then();
  };
  const close = () => { if (!dirty || window.confirm("You have changes that are not saved. Close without saving?")) onClose(); };
  const go = (i) => saveAnd(() => onIndex(i));

  // Keyboard: Ctrl or Cmd with S, Z and Shift Z; arrows nudge; Delete removes; Escape deselects, then closes.
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); if (dirty) save.mutate(); return; }
      if (typing(e.target)) return;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); setHistory((h) => (e.shiftKey ? redo(h) : undo(h))); return; }
      if (e.key === "Escape") { if (selected) setSelected(null); else close(); return; }
      if (!selected) return;
      if (e.key.startsWith("Arrow")) { e.preventDefault(); change(nudge(history.present, selected, e.key, e.shiftKey), `nudge-${selected}`); }
      if ((e.key === "Delete" || e.key === "Backspace") && !findElement(history.present, selected)?.locked) { e.preventDefault(); change(removeElement(history.present, selected)); setSelected(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Dragging works in millimetres: pixels are converted with the canvas width at the moment the drag starts.
  const begin = (e, target, mode) => {
    e.preventDefault(); e.stopPropagation();
    setSelected(target.id);
    if (target.locked) return;
    const rect = canvas.current.getBoundingClientRect();
    drag.current = { id: target.id, mode, x: e.clientX, y: e.clientY, rect, base: history.present, orig: { x: target.x, y: target.y, w: target.w, h: target.h, type: target.type } };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = pxToMm(e.clientX - d.x, d.rect.width, d.base.widthMm);
    const dy = pxToMm(e.clientY - d.y, d.rect.width, d.base.widthMm);
    const box = d.mode === "move" ? moveBox(d.orig, dx, dy, d.base) : resizeBox(d.orig, d.mode, dx, dy, d.base, { keepRatio: d.orig.type === "image" && d.mode.length === 2 });
    setLive(updateElement(d.base, d.id, { x: box.x, y: box.y, w: box.w, h: box.h }));
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d && live) change(live);
    setLive(null);
  };
  const dragProps = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  const overlay = useMemo(() => [...scene.elements].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)), [scene]);
  const pct = (v, total) => `${(v / total) * 100}%`;
  const busy = save.isPending || relayout.isPending;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-cream" role="dialog" aria-modal="true" aria-label={`Edit page ${page.order}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-paper px-4 py-2.5">
        <p className="mr-auto text-sm"><span className="font-display text-lg">Page {page.order}</span> <span className="text-muted">of {pages.length} · {label(page.type)}</span> {dirty && <Badge tone="warn">Unsaved</Badge>}</p>
        <Button variant="ghost" className="!py-1.5" disabled={index === 0 || busy} onClick={() => go(index - 1)}>Previous</Button>
        <Button variant="ghost" className="!py-1.5" disabled={index === pages.length - 1 || busy} onClick={() => go(index + 1)}>Next</Button>
        <span className="mx-1 hidden h-6 w-px bg-line sm:block" />
        <Button variant="ghost" className="!py-1.5" disabled={!canUndo(history)} onClick={() => setHistory(undo)} aria-label="Undo">Undo</Button>
        <Button variant="ghost" className="!py-1.5" disabled={!canRedo(history)} onClick={() => setHistory(redo)} aria-label="Redo">Redo</Button>
        <Button className="!py-1.5" disabled={!dirty} busy={save.isPending} onClick={() => save.mutate()}>Save</Button>
        <Button variant="ghost" className="!py-1.5" onClick={close}>Close</Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <main className="flex min-h-0 flex-1 items-start justify-center overflow-auto bg-ink/5 p-4" onPointerDown={() => setSelected(null)}>
          <div ref={canvas} className="relative shadow-xl" style={{ width: `min(100%, calc((100vh - 8rem) * ${scene.widthMm / scene.heightMm}))` }} onPointerDown={(e) => e.stopPropagation()}>
            <div className="pointer-events-none"><SceneView scene={scene} /></div>
            {overlay.map((o) => {
              const on = o.id === selected;
              return (
                <div key={o.id} data-testid={`box-${o.id}`} onPointerDown={(e) => begin(e, o, "move")} {...dragProps}
                  className={cx("absolute touch-none", on ? "border-2 border-brand" : "border border-transparent hover:border-sky hover:border-dashed", o.locked ? "cursor-not-allowed" : "cursor-move")}
                  style={{ left: pct(o.x, scene.widthMm), top: pct(o.y, scene.heightMm), width: pct(o.w, scene.widthMm), height: pct(o.h, scene.heightMm), zIndex: (o.zIndex ?? 0) + 10, transform: o.rotation ? `rotate(${o.rotation}deg)` : undefined }}>
                  {on && !o.locked && HANDLES.map((h) => (
                    <span key={h} data-testid={`handle-${h}`} onPointerDown={(e) => begin(e, o, h)} {...dragProps} className={cx("absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 border-brand bg-white", HANDLE_POS[h])} />
                  ))}
                </div>
              );
            })}
          </div>
        </main>

        <aside className="w-full shrink-0 space-y-4 overflow-y-auto border-t border-line bg-paper p-4 md:w-80 md:border-l md:border-t-0">
          <ErrorNote error={save.error ? { message: [save.error.message, ...(save.error.details ?? []).map((d) => d.message)].join(" ") } : relayout.error} />

          {!el && (
            <div>
              <p className="text-sm font-semibold">Click something on the page</p>
              <p className="mt-1 text-xs text-muted">Drag to move. Drag the squares to resize. Arrow keys nudge it by 1 mm (5 mm with Shift). Delete removes it.</p>
            </div>
          )}

          {el && (
            <div className="space-y-3">
              <p className="font-display text-lg">{nameOf(el)}</p>
              {el.locked && <p className="rounded-lg bg-sun/25 px-3 py-2 text-xs">This item is locked. Unlock it to move or resize it.</p>}

              {el.type === "text" && (
                <>
                  <label className="block text-xs text-muted">Words
                    <textarea rows={4} value={el.text} onChange={(e) => patch(el.id, { text: e.target.value }, "text")} className="mt-0.5 w-full rounded-lg border border-line bg-white px-2.5 py-2 text-sm text-ink" />
                  </label>
                  {el.contentKey && !el.override && <p className="text-xs text-muted">These words are the page's own text. Changing them here changes it everywhere.</p>}
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField name="Size (pt)" value={el.fontSizePt} min={6} max={120} onChange={(v) => patch(el.id, { fontSizePt: v }, "size")} />
                    <label className="block text-xs text-muted">Align
                      <select value={el.align} onChange={(e) => patch(el.id, { align: e.target.value })} className="mt-0.5 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink">
                        <option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option>
                      </select>
                    </label>
                  </div>
                </>
              )}

              {el.type === "image" && (
                <>
                  <label className="block text-xs text-muted">Fit
                    <select value={el.fit} onChange={(e) => patch(el.id, { fit: e.target.value })} className="mt-0.5 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink">
                      <option value="cover">Fill the box (crop the edges)</option><option value="contain">Show all of it</option><option value="fill">Stretch</option>
                    </select>
                  </label>
                  <PicturePicker bookId={bookId} current={el.assetId} onPick={(id) => patch(el.id, { assetId: id })} />
                  <Redraw bookId={bookId} pageId={page.id} dirty={dirty} onDone={redrawn} />
                </>
              )}

              {el.type === "vectorExercise" && <p className="text-xs text-muted">This exercise is drawn by code so it is always correct. You can move and resize it; to change what it asks, plan the pages again.</p>}

              <div className="grid grid-cols-2 gap-2">
                <NumberField name="Left (mm)" value={el.x} onChange={(v) => patch(el.id, moveBox(el, v - el.x, 0, scene), "x")} />
                <NumberField name="Top (mm)" value={el.y} onChange={(v) => patch(el.id, moveBox(el, 0, v - el.y, scene), "y")} />
                <NumberField name="Width (mm)" value={el.w} min={4} onChange={(v) => patch(el.id, resizeBox(el, "e", v - el.w, 0, scene), "w")} />
                <NumberField name="Height (mm)" value={el.h} min={4} onChange={(v) => patch(el.id, resizeBox(el, "s", 0, v - el.h, scene), "h")} />
              </div>
              {nearEdge(scene, el) && el.type !== "image" && <p className="text-xs text-[#7a5a00]">This is within 8 mm of the page edge. Print trimming can cut it off.</p>}

              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" className="!px-3 !py-1.5" onClick={() => change(restack(history.present, el.id, "front"))}>Bring forward</Button>
                <Button variant="ghost" className="!px-3 !py-1.5" onClick={() => change(restack(history.present, el.id, "back"))}>Send back</Button>
                <Button variant="ghost" className="!px-3 !py-1.5" onClick={() => patch(el.id, { locked: !el.locked })}>{el.locked ? "Unlock" : "Lock"}</Button>
                <Button variant="danger" className="!px-3 !py-1.5" disabled={el.locked} onClick={() => { change(removeElement(history.present, el.id)); setSelected(null); }}>Delete</Button>
              </div>
            </div>
          )}

          <div className="border-t border-line pt-3">
            <p className="text-xs font-semibold text-muted">On this page</p>
            <ul className="mt-1.5 space-y-1">
              {[...scene.elements].reverse().map((o) => (
                <li key={o.id}><button onClick={() => setSelected(o.id)} className={cx("w-full truncate rounded-md px-2 py-1 text-left text-xs", o.id === selected ? "bg-brand-soft text-brand-dark" : "hover:bg-ink/5")}>{nameOf(o)}{o.locked ? " (locked)" : ""}</button></li>
              ))}
            </ul>
          </div>

          <div className="border-t border-line pt-3">
            <p className="text-xs font-semibold text-muted">Checks for this page</p>
            {dirty && <p className="mt-1 text-xs text-muted">Save to refresh the checks.</p>}
            {!findings.length ? <p className="mt-1 text-xs text-brand-dark">Nothing to fix on this page.</p> : (
              <ul className="mt-1.5 space-y-1.5">{findings.map((f, i) => <li key={i} className="flex gap-2 text-xs"><Badge tone={f.severity === "CRITICAL" ? "bad" : "warn"}>{f.severity === "CRITICAL" ? "Fix" : "Look"}</Badge><span>{f.message}</span></li>)}</ul>
            )}
          </div>

          <div className="border-t border-line pt-3">
            <Button variant="ghost" className="w-full !py-1.5" busy={relayout.isPending} onClick={() => { if (window.confirm("Put this page back the way Miraboo laid it out? Your moves and size changes on this page will be lost. The words and pictures stay.")) relayout.mutate(); }}>Reset this page's layout</Button>
          </div>
          {save.isPending && <p className="flex items-center gap-2 text-xs text-muted"><Spinner className="h-3.5 w-3.5" /> Saving</p>}
        </aside>
      </div>
    </div>
  );
}

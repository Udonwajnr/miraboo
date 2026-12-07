"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge, Button, ErrorNote, Spinner, cx } from "@/components/ui";
import SceneView from "@/components/SceneView";
import {
  HANDLES,
  canRedo,
  canUndo,
  commit,
  createHistory,
  findElement,
  isSameScene,
  moveBox,
  nudge,
  pxToMm,
  redo,
  removeElement,
  resizeBox,
  restack,
  undo,
  updateElement,
} from "@/lib/editor";
import {
  addElement,
  duplicateElement,
  makeBackgroundPicture,
  makeImage,
  makeShape,
  makeText,
} from "@/lib/elements";
import { applyLayout } from "@/lib/layouts";
import { reorder } from "@/lib/pageRail";
import { Icon, IconButton } from "./controls";
import PageRail from "./PageRail";
import {
  ChecksTool,
  LayoutsTool,
  PageTool,
  PictureChat,
  PicturesTool,
  Properties,
  SelectHint,
  ShapesTool,
  TextTool,
} from "./SidePanels";

const HANDLE_POS = {
  nw: "left-0 top-0 cursor-nwse-resize",
  n: "left-1/2 top-0 cursor-ns-resize",
  ne: "right-0 top-0 cursor-nesw-resize",
  e: "right-0 top-1/2 cursor-ew-resize",
  se: "right-0 bottom-0 cursor-nwse-resize",
  s: "left-1/2 bottom-0 cursor-ns-resize",
  sw: "left-0 bottom-0 cursor-nesw-resize",
  w: "left-0 top-1/2 cursor-ew-resize",
};
const TOOLS = [
  ["select", "Select"],
  ["text", "Text"],
  ["shapes", "Shapes"],
  ["pictures", "Pictures"],
  ["chat", "Chat"],
  ["layouts", "Layouts"],
  ["page", "Page"],
  ["checks", "Checks"],
];
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const typing = (t) =>
  t instanceof HTMLElement &&
  (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
const AUTOSAVE_MS = 1200;

/** Opens the editor for a book: waits for the pages, and refuses while the book is being made. */
export default function Workspace({ bookId }) {
  const book = useQuery({
    queryKey: ["book", bookId],
    queryFn: () => api(`/books/${bookId}`),
  });
  const pages = useQuery({
    queryKey: ["pages", bookId],
    queryFn: () => api(`/books/${bookId}/pages`),
  });
  const back = `/books/${bookId}`;
  const shell = (children) => (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-cream p-6 text-center">
      {children}
    </div>
  );
  if (book.isPending || pages.isPending)
    return shell(<Spinner className="h-8 w-8 text-brand" />);
  if (book.error || pages.error)
    return shell(
      <div className="max-w-sm">
        <ErrorNote error={book.error ?? pages.error} />
        <Link
          href="/"
          className="mt-4 inline-block text-sm text-brand-dark underline"
        >
          Back to books
        </Link>
      </div>,
    );
  if (book.data.status === "GENERATING")
    return shell(
      <div>
        <p className="font-display text-xl">The book is being made.</p>
        <p className="mt-1 text-sm text-muted">
          Editing opens when it finishes.
        </p>
        <Link
          href={back}
          className="mt-4 inline-block text-sm text-brand-dark underline"
        >
          Back to the book
        </Link>
      </div>,
    );
  if (!pages.data.length)
    return shell(
      <div>
        <p className="font-display text-xl">There are no pages to edit yet.</p>
        <p className="mt-1 text-sm text-muted">Plan and make the book first.</p>
        <Link
          href={back}
          className="mt-4 inline-block text-sm text-brand-dark underline"
        >
          Back to the book
        </Link>
      </div>,
    );
  return <Editor bookId={bookId} book={book.data} pages={pages.data} />;
}

function Editor({ bookId, book, pages }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const canvas = useRef(null);
  const drag = useRef(null);

  const [activeId, setActiveId] = useState(() => {
    const want = new URLSearchParams(window.location.search).get("page");
    return pages.find((p) => p.id === want)?.id ?? pages[0].id;
  });
  const page = pages.find((p) => p.id === activeId) ?? pages[0];
  const index = pages.indexOf(page);

  const [history, setHistory] = useState(() => createHistory(page.scene));
  const [saved, setSaved] = useState(page.scene); // the version the server has, as far as we know
  const [live, setLive] = useState(null); // the box being dragged, before it is a step in the history
  const [selected, setSelected] = useState(null);
  const [tool, setTool] = useState("select");
  const [zoom, setZoom] = useState(1);
  const [grid, setGrid] = useState(false);
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState(null);

  const scene = live ?? history.present;
  const dirty = !isSameScene(history.present, saved);
  const el = selected ? findElement(scene, selected) : null;
  const latest = useRef({});
  latest.current = { history, dirty, pageId: page.id };

  const report = useQuery({
    queryKey: ["quality", bookId],
    queryFn: () => api(`/books/${bookId}/quality`),
    retry: false,
  });
  const findings = (report.data?.issues ?? []).filter(
    (i) => i.pageId === page.id && i.severity !== "INFO",
  );

  // Another page replaces the working copy. Changes to the same page from outside never do,
  // so a refresh can never wipe what is being typed.
  const shown = useRef(page.id);
  useEffect(() => {
    if (page.id !== activeId) {
      setActiveId(page.id);
      return;
    }
    if (shown.current === page.id) return;
    shown.current = page.id;
    setSelected(null);
    setLive(null);
    setHistory(createHistory(page.scene));
    setSaved(page.scene);
    window.history.replaceState(null, "", `?page=${page.id}`);
  }, [page.id, page.scene, activeId]);

  const refresh = (keys = ["quality", "book", "exports"]) =>
    keys.forEach((k) =>
      queryClient.invalidateQueries({ queryKey: [k, bookId] }),
    );
  const putPage = (data) =>
    queryClient.setQueryData(["pages", bookId], (old) =>
      old?.map((p) => (p.id === data.page.id ? data.page : p)),
    );

  const save = useMutation({
    mutationFn: ({ pageId, scene: body }) =>
      api(`/books/${bookId}/pages/${pageId}`, {
        method: "PATCH",
        body: { scene: body },
      }),
    onSuccess: (data, vars) => {
      putPage(data);
      if (shown.current === vars.pageId) setSaved(vars.scene);
      refresh();
    },
  });

  /** Saves right now if anything is unsaved. Returns false if the save failed. */
  const flush = async () => {
    const { history: h, dirty: d, pageId } = latest.current;
    if (!d) return true;
    try {
      await save.mutateAsync({ pageId, scene: h.present });
      return true;
    } catch {
      return false;
    }
  };

  // Autosave: a moment after the last change. A save that failed is not retried until something changes.
  useEffect(() => {
    if (!dirty || live || save.isPending) return;
    if (save.isError && save.variables?.scene === history.present) return;
    const timer = setTimeout(
      () => save.mutate({ pageId: page.id, scene: history.present }),
      AUTOSAVE_MS,
    );
    return () => clearTimeout(timer);
  }, [dirty, live, history.present, save.isPending, save.isError]);

  const change = (next, key) => setHistory((h) => commit(h, next, { key }));
  const patch = (id, fields, key) =>
    change(updateElement(history.present, id, fields), key && `${key}-${id}`);
  const add = (item) => {
    change(addElement(history.present, item));
    setSelected(item.id);
    setTool("select");
  };

  // Page actions all save first, so the server never sees a change to a page it has not got yet.
  const manage = useMutation({
    mutationFn: async ({ method, path, body }) => {
      if (!(await flush()))
        throw new Error(
          "Your changes could not be saved, so the pages were not changed.",
        );
      return api(`/books/${bookId}${path}`, { method, body });
    },
    onSuccess: (data, vars) => {
      queryClient.setQueryData(["pages", bookId], data.pages);
      refresh();
      setActiveId(data.pageId ?? vars.next ?? activeId);
    },
  });
  const addPage = (kind, afterPageId) =>
    manage.mutate({
      method: "POST",
      path: "/pages",
      body: { kind, afterPageId: afterPageId ?? page.id },
    });
  const copyPage = (id) =>
    manage.mutate({ method: "POST", path: `/pages/${id}/duplicate`, body: {} });
  const deletePage = (id, next) => {
    if (
      window.confirm(
        "Delete this page? The words and layout on it are lost. You can undo this only by adding the page again.",
      )
    )
      manage.mutate({ method: "DELETE", path: `/pages/${id}`, next });
  };

  const reorderPages = useMutation({
    mutationFn: (ids) =>
      api(`/books/${bookId}/pages/order`, {
        method: "PUT",
        body: { pageIds: ids },
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["pages", bookId], data.pages);
      refresh();
    },
    onError: () =>
      queryClient.invalidateQueries({ queryKey: ["pages", bookId] }),
  });
  const movePage = (from, to) => {
    const next = reorder(pages, from, to);
    if (next === pages) return;
    queryClient.setQueryData(["pages", bookId], next);
    reorderPages.mutate(next.map((p) => p.id));
  };

  const relayout = useMutation({
    mutationFn: () =>
      api(`/books/${bookId}/pages/${page.id}/relayout`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (data) => {
      putPage(data);
      refresh(["quality", "book"]);
      setHistory(createHistory(data.page.scene));
      setSaved(data.page.scene);
      setSelected(null);
    },
  });
  const redrawn = (data) => {
    putPage(data);
    refresh(["quality", "book"]);
    setHistory(createHistory(data.page.scene));
    setSaved(data.page.scene);
  };

  const rebuild = useMutation({
    mutationFn: async () => {
      if (!(await flush()))
        throw new Error(
          "Your changes could not be saved, so the PDF was not started.",
        );
      return api(`/books/${bookId}/rebuild`, { method: "POST", body: {} });
    },
    onSuccess: () => {
      setNotice(
        "A new draft PDF is being made. You will find it in Files when it is ready.",
      );
      refresh(["jobs", "exports", "book"]);
    },
  });

  const goTo = async (id) => {
    if (id !== page.id && (await flush())) setActiveId(id);
  };
  const leave = async () => {
    if (await flush()) router.push(`/books/${bookId}`);
  };

  // Keyboard: Ctrl or Cmd with S, Z, Shift Z and D; arrows nudge; Delete removes; Escape deselects.
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "s") {
        e.preventDefault();
        flush();
        return;
      }
      if (typing(e.target)) return;
      if (mod && k === "z") {
        e.preventDefault();
        setHistory((h) => (e.shiftKey ? redo(h) : undo(h)));
        return;
      }
      if (mod && k === "d" && selected) {
        e.preventDefault();
        const copy = duplicateElement(history.present, selected);
        if (copy.id) {
          change(copy.scene);
          setSelected(copy.id);
        }
        return;
      }
      if (k === "escape") {
        if (preview) setPreview(false);
        else setSelected(null);
        return;
      }
      if (!selected) return;
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        change(
          nudge(history.present, selected, e.key, e.shiftKey),
          `nudge-${selected}`,
        );
      }
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !findElement(history.present, selected)?.locked
      ) {
        e.preventDefault();
        change(removeElement(history.present, selected));
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Dragging works in millimetres: pixels are converted with the canvas width when the drag starts, so zoom needs no special case.
  const begin = (e, target, mode) => {
    e.preventDefault();
    e.stopPropagation();
    setSelected(target.id);
    setTool("select");
    if (target.locked) return;
    const rect = canvas.current.getBoundingClientRect();
    drag.current = {
      id: target.id,
      mode,
      x: e.clientX,
      y: e.clientY,
      rect,
      base: history.present,
      orig: {
        x: target.x,
        y: target.y,
        w: target.w,
        h: target.h,
        type: target.type,
      },
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = pxToMm(e.clientX - d.x, d.rect.width, d.base.widthMm);
    const dy = pxToMm(e.clientY - d.y, d.rect.width, d.base.widthMm);
    const box =
      d.mode === "move"
        ? moveBox(d.orig, dx, dy, d.base)
        : resizeBox(d.orig, d.mode, dx, dy, d.base, {
            keepRatio: d.orig.type === "image" && d.mode.length === 2,
          });
    setLive(
      updateElement(d.base, d.id, { x: box.x, y: box.y, w: box.w, h: box.h }),
    );
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d && live) change(live);
    setLive(null);
  };
  const dragProps = {
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
  };

  const overlay = useMemo(
    () => [...scene.elements].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)),
    [scene],
  );
  const pct = (v, total) => `${(v / total) * 100}%`;
  const ratio = scene.widthMm / scene.heightMm;
  const busy = manage.isPending || reorderPages.isPending;
  const selectedImage = el?.type === "image";
  const status = save.isPending
    ? "Saving…"
    : save.isError && dirty
      ? "Not saved"
      : dirty
        ? "Unsaved"
        : "Saved";
  const problem =
    save.error ??
    manage.error ??
    relayout.error ??
    rebuild.error ??
    reorderPages.error;
  const problemText = problem
    ? [problem.message, ...(problem.details ?? []).map((d) => d.message)].join(
        " ",
      )
    : null;
  const total = report.data?.summary;

  const panel = (() => {
    if (tool === "text") {
      const linked =
        el?.type === "text" && el.contentKey === "content.text" && !el.override;
      return (
        <TextTool
          onAdd={() => add(makeText(history.present))}
          bookId={bookId}
          pageId={page.id}
          dirty={dirty}
          canRewrite={linked}
          onUseText={(text) => patch(el.id, { text })}
        />
      );
    }
    if (tool === "shapes")
      return (
        <ShapesTool
          onAdd={(shape, fill) => add(makeShape(history.present, shape, fill))}
        />
      );
    if (tool === "pictures") {
      return (
        <PicturesTool
          bookId={bookId}
          pageId={page.id}
          dirty={dirty}
          selectedImage={selectedImage}
          onAdd={(a) => add(makeImage(history.present, a))}
          onReplace={(a) => el && patch(el.id, { assetId: a.id })}
          onBackground={(a) => {
            change(
              addElement(
                history.present,
                makeBackgroundPicture(history.present, a.id),
              ),
            );
          }}
          onRedrawn={redrawn}
        />
      );
    }
    if (tool === "chat")
      return (
        <PictureChat
          key={page.id}
          bookId={bookId}
          pageId={page.id}
          dirty={dirty}
          onDone={redrawn}
        />
      );
    if (tool === "layouts")
      return (
        <LayoutsTool
          scene={history.present}
          onApply={(key) => change(applyLayout(history.present, key))}
          resetting={relayout.isPending}
          onReset={() => {
            if (
              window.confirm(
                "Put this page back the way Miraboo laid it out? Your moves and size changes on this page will be lost. The words and pictures stay.",
              )
            )
              relayout.mutate();
          }}
        />
      );
    if (tool === "page") {
      const cover = page.type === "FRONT_COVER" || page.type === "BACK_COVER";
      return (
        <PageTool
          page={page}
          scene={scene}
          busy={busy}
          canDelete={!cover && pages.length > 2}
          onBackground={(c) => change({ ...history.present, background: c })}
          onAdd={(kind) => addPage(kind, page.id)}
          onCopy={() => copyPage(page.id)}
          onDelete={() =>
            deletePage(page.id, pages[index + 1]?.id ?? pages[index - 1]?.id)
          }
        />
      );
    }
    if (tool === "checks")
      return (
        <ChecksTool
          findings={findings}
          dirty={dirty || save.isPending}
          total={total}
        />
      );
    if (el) {
      return (
        <Properties
          el={el}
          scene={scene}
          patch={patch}
          restack={(where) => change(restack(history.present, el.id, where))}
          duplicate={() => {
            const copy = duplicateElement(history.present, el.id);
            if (copy.id) {
              change(copy.scene);
              setSelected(copy.id);
            }
          }}
          remove={() => {
            change(removeElement(history.present, el.id));
            setSelected(null);
          }}
        />
      );
    }
    return (
      <SelectHint
        scene={scene}
        selected={selected}
        onPick={(id) => {
          setSelected(id);
          setTool("select");
        }}
      />
    );
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-cream"
      role="dialog"
      aria-modal="true"
      aria-label={`Editing page ${page.order}`}
    >
      <header className="flex items-center gap-2 border-b border-line bg-paper px-3 py-2">
        <button
          type="button"
          onClick={leave}
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-semibold text-muted hover:bg-ink/5 hover:text-ink"
        >
          <Icon name="back" className="h-4 w-4" /> Back to book
        </button>
        <p className="mr-auto truncate font-display text-lg">{book.title}</p>
        <IconButton
          icon="undo"
          label="Undo"
          disabled={!canUndo(history)}
          onClick={() => setHistory(undo)}
        />
        <IconButton
          icon="redo"
          label="Redo"
          disabled={!canRedo(history)}
          onClick={() => setHistory(redo)}
        />
        <span
          role="status"
          data-testid="save-status"
          className={cx(
            "w-20 text-right text-xs",
            status === "Not saved"
              ? "font-semibold text-[#9b2c24]"
              : "text-muted",
          )}
        >
          {status}
        </span>
        {status === "Not saved" && (
          <Button
            variant="soft"
            className="!px-3 !py-1.5"
            onClick={() => flush()}
          >
            Try again
          </Button>
        )}
        {total &&
          (total.critical > 0 ? (
            <Badge tone="bad">{total.critical} to fix</Badge>
          ) : (
            <Badge tone="good">No must-fix</Badge>
          ))}
        <Button
          variant={preview ? "primary" : "ghost"}
          className="!px-3 !py-1.5"
          onClick={() => {
            setPreview((v) => !v);
            setSelected(null);
          }}
        >
          {preview ? "Back to editing" : "Preview"}
        </Button>
        <Button
          variant="soft"
          className="hidden !px-3 !py-1.5 sm:inline-flex"
          busy={rebuild.isPending}
          onClick={() => rebuild.mutate()}
        >
          Make draft PDF
        </Button>
      </header>

      {(problemText || notice) && (
        <div className="flex items-center gap-3 border-b border-line bg-paper px-4 py-1.5 text-xs">
          {problemText ? (
            <p role="alert" className="text-[#9b2c24]">
              {problemText}
            </p>
          ) : (
            <p className="text-brand-dark">{notice}</p>
          )}
          <button
            type="button"
            className="ml-auto text-muted underline"
            onClick={() => {
              setNotice(null);
              [save, manage, relayout, rebuild, reorderPages].forEach((m) =>
                m.reset(),
              );
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <PageRail
          pages={pages}
          activeId={page.id}
          busy={busy}
          onOpen={goTo}
          onMove={movePage}
          onAdd={addPage}
          onCopy={copyPage}
          onDelete={deletePage}
        />

        {!preview && (
          <nav
            aria-label="Tools"
            className="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-line bg-paper py-2"
          >
            {TOOLS.map(([key, name]) => (
              <button
                type="button"
                key={key}
                onClick={() => setTool(key)}
                aria-pressed={tool === key}
                className={cx(
                  "flex w-14 flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-[10px] font-semibold",
                  tool === key
                    ? "bg-brand-soft text-brand-dark"
                    : "text-muted hover:bg-ink/5 hover:text-ink",
                )}
              >
                <Icon name={key} className="h-5 w-5" />
                {name}
              </button>
            ))}
          </nav>
        )}

        <main
          className="flex min-h-0 min-w-0 flex-1 overflow-auto bg-ink/5 p-6"
          onPointerDown={() => setSelected(null)}
        >
          <div
            ref={canvas}
            data-testid="canvas"
            className="relative m-auto shrink-0 shadow-xl"
            style={{
              width: `calc(min(100%, (100vh - 11rem) * ${ratio}) * ${zoom})`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="pointer-events-none">
              <SceneView scene={scene} />
            </div>
            {grid && !preview && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  zIndex: 5,
                  backgroundImage:
                    "linear-gradient(to right, rgba(33,122,92,.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(33,122,92,.22) 1px, transparent 1px)",
                  backgroundSize: `${(10 / scene.widthMm) * 100}% ${(10 / scene.heightMm) * 100}%`,
                }}
              />
            )}
            {!preview &&
              overlay.map((o) => {
                const on = o.id === selected;
                return (
                  <div
                    key={o.id}
                    data-testid={`box-${o.id}`}
                    onPointerDown={(e) => begin(e, o, "move")}
                    {...dragProps}
                    className={cx(
                      "absolute touch-none",
                      on
                        ? "border-2 border-brand"
                        : "border border-transparent hover:border-dashed hover:border-sky",
                      o.locked ? "cursor-not-allowed" : "cursor-move",
                    )}
                    style={{
                      left: pct(o.x, scene.widthMm),
                      top: pct(o.y, scene.heightMm),
                      width: pct(o.w, scene.widthMm),
                      height: pct(o.h, scene.heightMm),
                      zIndex: (o.zIndex ?? 0) + 10,
                      transform: o.rotation
                        ? `rotate(${o.rotation}deg)`
                        : undefined,
                    }}
                  >
                    {on &&
                      !o.locked &&
                      HANDLES.map((h) => (
                        <span
                          key={h}
                          data-testid={`handle-${h}`}
                          onPointerDown={(e) => begin(e, o, h)}
                          {...dragProps}
                          className={cx(
                            "absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 border-brand bg-white",
                            HANDLE_POS[h],
                          )}
                        />
                      ))}
                  </div>
                );
              })}
          </div>
        </main>

        {!preview && (
          <aside
            aria-label="Settings"
            className="hidden w-80 shrink-0 overflow-y-auto border-l border-line bg-paper p-4 md:block"
          >
            {panel}
          </aside>
        )}
      </div>

      <footer className="flex items-center gap-3 border-t border-line bg-paper px-3 py-1.5 text-sm">
        <IconButton
          icon="up"
          label="Previous page"
          className="-rotate-90"
          disabled={index === 0 || busy}
          onClick={() => goTo(pages[index - 1].id)}
        />
        <span className="text-xs text-muted">
          Page <strong className="text-ink">{page.order}</strong> of{" "}
          {pages.length}
        </span>
        <IconButton
          icon="down"
          label="Next page"
          className="-rotate-90"
          disabled={index === pages.length - 1 || busy}
          onClick={() => goTo(pages[index + 1].id)}
        />
        <span className="mx-auto flex items-center gap-1">
          <IconButton
            icon="minus"
            label="Zoom out"
            disabled={zoom <= ZOOMS[0]}
            onClick={() =>
              setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)] ?? 1)
            }
          />
          <button
            type="button"
            aria-label="Fit page"
            title="Fit page"
            onClick={() => setZoom(1)}
            className="w-14 rounded-lg px-1 py-1 text-center text-xs font-semibold hover:bg-ink/5"
          >
            {Math.round(zoom * 100)}%
          </button>
          <IconButton
            icon="plus"
            label="Zoom in"
            disabled={zoom >= ZOOMS.at(-1)}
            onClick={() =>
              setZoom(
                (z) =>
                  ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)] ?? 1,
              )
            }
          />
        </span>
        <IconButton
          icon="grid"
          label={
            grid ? "Hide grid (10 mm squares)" : "Show grid (10 mm squares)"
          }
          active={grid}
          onClick={() => setGrid((g) => !g)}
        />
      </footer>
    </div>
  );
}

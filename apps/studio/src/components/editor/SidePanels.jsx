"use client";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, upload, usd } from "@/lib/api";
import { Badge, Button, ErrorNote, cx } from "@/components/ui";
import { moveBox, nearEdge, resizeBox } from "@/lib/editor";
import { FONTS, SWATCHES } from "@/lib/elements";
import { LAYOUTS, canLayout } from "@/lib/layouts";
import { ColorField, NumberField, Section, Toggle } from "./controls";

export const nameOf = (el) =>
  el.type === "text"
    ? `Text: ${el.text.slice(0, 22) || "(empty)"}`
    : el.type === "image"
      ? "Picture"
      : el.type === "vectorExercise"
        ? `${el.exerciseKind} exercise`
        : el.type === "shape"
          ? el.shape === "ellipse"
            ? "Circle"
            : "Box"
          : "Group";

const select =
  "mt-0.5 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink";

/** Everything about the one selected item. */
export function Properties({ el, scene, patch, restack, duplicate, remove }) {
  const pos = (fields, key) => patch(el.id, fields, key);
  return (
    <div className="space-y-4">
      <p className="font-display text-lg">{nameOf(el)}</p>
      {el.locked && (
        <p className="rounded-lg bg-sun/25 px-3 py-2 text-xs">
          This item is locked. Unlock it to move or resize it.
        </p>
      )}

      {el.type === "text" && (
        <>
          <Section title="Words">
            <textarea
              aria-label="Words"
              rows={4}
              value={el.text}
              onChange={(e) => patch(el.id, { text: e.target.value }, "text")}
              className="w-full rounded-lg border border-line bg-white px-2.5 py-2 text-sm"
            />
            {el.contentKey && !el.override && (
              <p className="text-xs text-muted">
                These words are the page's own text. Changing them here changes
                it everywhere.
              </p>
            )}
          </Section>
          <Section title="Look">
            <label className="block text-xs text-muted">
              Font
              <select
                value={el.fontFamily}
                onChange={(e) => patch(el.id, { fontFamily: e.target.value })}
                className={select}
              >
                {[...new Set([el.fontFamily, ...FONTS])].map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                name="Size (pt)"
                value={el.fontSizePt}
                min={6}
                max={120}
                onChange={(v) => patch(el.id, { fontSizePt: v }, "size")}
              />
              <NumberField
                name="Line spacing"
                value={el.lineHeight}
                step={0.1}
                min={0.8}
                max={3}
                onChange={(v) => patch(el.id, { lineHeight: v }, "lh")}
              />
            </div>
            <div className="flex gap-1.5">
              <Toggle
                label="Bold"
                on={el.bold}
                onClick={() => patch(el.id, { bold: !el.bold })}
                className="font-bold"
              >
                B
              </Toggle>
              <Toggle
                label="Italic"
                on={el.italic}
                onClick={() => patch(el.id, { italic: !el.italic })}
                className="italic"
              >
                I
              </Toggle>
              <span className="mx-1 w-px bg-line" />
              {[
                ["left", "Left"],
                ["center", "Centre"],
                ["right", "Right"],
              ].map(([v, n]) => (
                <Toggle
                  key={v}
                  label={`Align ${n.toLowerCase()}`}
                  on={el.align === v}
                  onClick={() => patch(el.id, { align: v })}
                >
                  {n}
                </Toggle>
              ))}
            </div>
            <ColorField
              name="Colour"
              value={el.color}
              onChange={(c) => patch(el.id, { color: c })}
            />
          </Section>
        </>
      )}

      {el.type === "shape" && (
        <Section title="Look">
          <ColorField
            name="Fill"
            value={el.fill}
            allowNone
            onChange={(c) => patch(el.id, { fill: c })}
          />
          <ColorField
            name="Outline"
            value={el.stroke}
            allowNone
            onChange={(c) =>
              patch(el.id, {
                stroke: c,
                strokeWidthMm: c && !el.strokeWidthMm ? 1 : el.strokeWidthMm,
              })
            }
          />
          {el.stroke && (
            <NumberField
              name="Outline width (mm)"
              value={el.strokeWidthMm}
              step={0.5}
              min={0.3}
              max={10}
              onChange={(v) => patch(el.id, { strokeWidthMm: v }, "sw")}
            />
          )}
        </Section>
      )}

      {el.type === "image" && (
        <Section title="Picture">
          <label className="block text-xs text-muted">
            Fit
            <select
              value={el.fit}
              onChange={(e) => patch(el.id, { fit: e.target.value })}
              className={select}
            >
              <option value="cover">Fill the box (crop the edges)</option>
              <option value="contain">Show all of it</option>
              <option value="fill">Stretch</option>
            </select>
          </label>
          <p className="text-xs text-muted">
            To use a different picture, open the Pictures tool and choose "Use
            on selected picture".
          </p>
        </Section>
      )}

      {el.type === "vectorExercise" && (
        <p className="text-xs text-muted">
          This exercise is drawn by code so it is always correct. You can move
          and resize it; to change what it asks, plan the pages again.
        </p>
      )}

      <Section title="Position and size">
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            name="Left (mm)"
            value={el.x}
            onChange={(v) => pos(moveBox(el, v - el.x, 0, scene), "x")}
          />
          <NumberField
            name="Top (mm)"
            value={el.y}
            onChange={(v) => pos(moveBox(el, 0, v - el.y, scene), "y")}
          />
          <NumberField
            name="Width (mm)"
            value={el.w}
            min={4}
            onChange={(v) => pos(resizeBox(el, "e", v - el.w, 0, scene), "w")}
          />
          <NumberField
            name="Height (mm)"
            value={el.h}
            min={4}
            onChange={(v) => pos(resizeBox(el, "s", 0, v - el.h, scene), "h")}
          />
          <NumberField
            name="Turn (degrees)"
            value={el.rotation ?? 0}
            min={-180}
            max={180}
            onChange={(v) => patch(el.id, { rotation: v }, "rot")}
          />
          <label className="block text-xs text-muted">
            See-through
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={el.opacity ?? 1}
              aria-label="Opacity"
              onChange={(e) =>
                patch(el.id, { opacity: Number(e.target.value) }, "op")
              }
              className="mt-2.5 w-full accent-[#2c9b76]"
            />
          </label>
        </div>
        {nearEdge(scene, el) && el.type !== "image" && (
          <p className="text-xs text-[#7a5a00]">
            This is within 8 mm of the page edge. Print trimming can cut it off.
          </p>
        )}
      </Section>

      <Section title="Arrange">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            className="!px-3 !py-1.5"
            onClick={() => restack("front")}
          >
            Bring forward
          </Button>
          <Button
            variant="ghost"
            className="!px-3 !py-1.5"
            onClick={() => restack("back")}
          >
            Send back
          </Button>
          <Button variant="ghost" className="!px-3 !py-1.5" onClick={duplicate}>
            Copy
          </Button>
          <Button
            variant="ghost"
            className="!px-3 !py-1.5"
            onClick={() => patch(el.id, { locked: !el.locked })}
          >
            {el.locked ? "Unlock" : "Lock"}
          </Button>
          <Button
            variant="danger"
            className="!px-3 !py-1.5"
            disabled={el.locked}
            onClick={remove}
          >
            Delete
          </Button>
        </div>
      </Section>
    </div>
  );
}

export function SelectHint({ scene, selected, onPick }) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-semibold">Click something on the page</p>
        <p className="mt-1 text-xs text-muted">
          Drag to move. Drag the squares to resize. Arrow keys nudge it by 1 mm
          (5 mm with Shift). Delete removes it. Ctrl or Cmd with D copies it.
        </p>
      </div>
      <Section title="On this page">
        <ul className="space-y-1">
          {[...scene.elements].reverse().map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => onPick(o.id)}
                className={cx(
                  "w-full truncate rounded-md px-2 py-1 text-left text-xs",
                  o.id === selected
                    ? "bg-brand-soft text-brand-dark"
                    : "hover:bg-ink/5",
                )}
              >
                {nameOf(o)}
                {o.locked ? " (locked)" : ""}
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

/** Three new versions of the page's words. Picking one types it into the selected box, so Undo still works. */
function Rewrite({ bookId, pageId, dirty, onUse }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [options, setOptions] = useState([]);
  const rewrite = useMutation({
    mutationFn: () =>
      api(`/books/${bookId}/pages/${pageId}/rewrite`, {
        method: "POST",
        body: { instruction: note },
      }),
    onSuccess: (data) => {
      setOptions(data.options);
      ["usage", "book", "estimate"].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k, bookId] }),
      );
    },
  });
  return (
    <div className="rounded-xl bg-cream p-3">
      <p className="text-xs font-semibold text-muted">
        Write this page's words again
      </p>
      <p className="mt-1 text-xs text-muted">
        You get three new versions to choose from. Nothing changes until you
        pick one. It costs a fraction of a cent.
      </p>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={200}
        placeholder="Optional: shorter, funnier, add the moon…"
        aria-label="What should change"
        className="mt-2 w-full rounded-md border border-line bg-white px-2 py-1.5 text-xs"
      />
      {dirty && (
        <p className="mt-1 text-xs text-[#7a5a00]">
          Your changes are saving. Try again in a moment.
        </p>
      )}
      <Button
        variant="soft"
        className="mt-2 w-full !py-1.5"
        disabled={dirty}
        busy={rewrite.isPending}
        onClick={() => rewrite.mutate()}
      >
        {options.length ? "Give me three more" : "Write it again"}
      </Button>
      <ErrorNote error={rewrite.error} />
      <ul className="mt-2 space-y-2">
        {options.map((text, i) => (
          <li
            key={`${i}-${text.slice(0, 12)}`}
            className="rounded-lg border border-line bg-white p-2"
          >
            <p className="whitespace-pre-wrap text-xs">{text}</p>
            <Button
              variant="ghost"
              className="mt-1.5 !py-1"
              onClick={() => {
                onUse(text);
                setOptions([]);
              }}
            >
              Use this one
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TextTool({
  onAdd,
  bookId,
  pageId,
  dirty,
  canRewrite,
  onUseText,
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Words</p>
      <p className="text-xs text-muted">
        Adds a text box in the middle of the page. Type in it, then change the
        font, size and colour.
      </p>
      <Button className="w-full" onClick={onAdd}>
        Add a text box
      </Button>
      {canRewrite ? (
        <Rewrite
          bookId={bookId}
          pageId={pageId}
          dirty={dirty}
          onUse={onUseText}
        />
      ) : (
        <p className="text-xs text-muted">
          To get new versions of the story words, click the page's story text
          first.
        </p>
      )}
    </div>
  );
}

export function ShapesTool({ onAdd }) {
  const [fill, setFill] = useState("#FFCB57");
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Shapes</p>
      <ColorField name="Colour" value={fill} onChange={setFill} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="ghost" onClick={() => onAdd("rect", fill)}>
          Box
        </Button>
        <Button variant="ghost" onClick={() => onAdd("ellipse", fill)}>
          Circle
        </Button>
      </div>
      <p className="text-xs text-muted">
        Shapes go in front. Use Send back to put one behind your words.
      </p>
    </div>
  );
}

function Redraw({ bookId, pageId, dirty, onDone }) {
  const [note, setNote] = useState("");
  const queryClient = useQueryClient();
  const estimate = useQuery({
    queryKey: ["estimate", bookId],
    queryFn: () => api(`/books/${bookId}/estimate`),
  });
  const [ok, setOk] = useState(false);
  const redraw = useMutation({
    mutationFn: () =>
      api(`/books/${bookId}/pages/${pageId}/redraw`, {
        method: "POST",
        body: { approveBudget: true, instruction: note },
      }),
    onSuccess: (data) => {
      setOk(false);
      ["usage", "book", "assets", "estimate"].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k, bookId] }),
      );
      onDone(data);
    },
  });
  return (
    <div className="rounded-xl bg-cream p-3">
      <p className="text-xs font-semibold text-muted">
        Draw this page's picture again
      </p>
      <p className="mt-1 text-xs text-muted">
        {estimate.data?.priced ? (
          <>
            About{" "}
            <strong className="text-ink">{usd(estimate.data?.imageUsd)}</strong>{" "}
            for one new picture. The words and layout stay.
          </>
        ) : (
          "Demo mode: free."
        )}
      </p>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={200}
        placeholder="Optional: at night, bigger moon, no hat…"
        aria-label="What should change in the picture"
        className="mt-2 w-full rounded-md border border-line bg-white px-2 py-1.5 text-xs"
      />
      <p className="mt-1 text-xs text-muted">
        The old picture stays in your Pictures list, so you can switch back.
      </p>
      {dirty && (
        <p className="mt-1 text-xs text-[#7a5a00]">
          Your changes are saving. Try again in a moment.
        </p>
      )}
      <label className="mt-2 flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 accent-[#2c9b76]"
          checked={ok}
          onChange={(e) => setOk(e.target.checked)}
        />{" "}
        <span>I approve this cost.</span>
      </label>
      <Button
        variant="soft"
        className="mt-2 w-full !py-1.5"
        disabled={!ok || dirty}
        busy={redraw.isPending}
        onClick={() => redraw.mutate()}
      >
        Draw it again
      </Button>
      <ErrorNote error={redraw.error} />
    </div>
  );
}

export function PicturesTool({
  bookId,
  pageId,
  dirty,
  selectedImage,
  onAdd,
  onReplace,
  onBackground,
  onRedrawn,
}) {
  const assets = useQuery({
    queryKey: ["assets", bookId],
    queryFn: () => api(`/books/${bookId}/assets`),
  });
  const queryClient = useQueryClient();
  const input = useRef(null);
  const [chosen, setChosen] = useState(null);
  const send = useMutation({
    mutationFn: (file) => upload(`/books/${bookId}/assets/upload`, file),
    onSuccess: (asset) => {
      queryClient.invalidateQueries({ queryKey: ["assets", bookId] });
      setChosen(asset);
    },
  });
  const pictures = (assets.data ?? []).filter((a) => a.kind === "PAGE_ART");
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Pictures</p>
      <div className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto">
        {pictures.map((a) => (
          <button
            type="button"
            key={a.id}
            onClick={() => setChosen(a)}
            aria-label="Choose this picture"
            aria-pressed={chosen?.id === a.id}
            className={cx(
              "overflow-hidden rounded-md border-2",
              chosen?.id === a.id
                ? "border-brand"
                : "border-transparent hover:border-line",
            )}
          >
            <img
              src={`/api/v1/assets/${a.id}/file`}
              alt=""
              className="aspect-square w-full object-cover"
            />
          </button>
        ))}
        {!pictures.length && !assets.isPending && (
          <p className="col-span-4 text-xs text-muted">
            No pictures yet. Upload one below.
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Button
          className="!py-1.5"
          disabled={!chosen}
          onClick={() => onAdd(chosen)}
        >
          Add to this page
        </Button>
        <Button
          variant="soft"
          className="!py-1.5"
          disabled={!chosen || !selectedImage}
          onClick={() => onReplace(chosen)}
        >
          Use on selected picture
        </Button>
        <Button
          variant="ghost"
          className="!py-1.5"
          disabled={!chosen}
          onClick={() => onBackground(chosen)}
        >
          Use as page background
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        data-testid="upload-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) send.mutate(f);
          e.target.value = "";
        }}
      />
      <Button
        variant="ghost"
        className="w-full !py-1.5"
        onClick={() => input.current?.click()}
        busy={send.isPending}
      >
        Upload your own picture
      </Button>
      <ErrorNote error={send.error} />
      {selectedImage && (
        <Redraw
          bookId={bookId}
          pageId={pageId}
          dirty={dirty}
          onDone={onRedrawn}
        />
      )}
    </div>
  );
}

const CHAT_SOURCE = {
  drawn: "First picture",
  redrawn: "Drawn again",
  changed: "Changed",
  uploaded: "Uploaded",
};

/**
 * A short conversation about one page's picture. Say what to change, and the current picture is
 * changed (or a new one is drawn). Every version stays in the thread, and any of them can be put back.
 */
export function PictureChat({ bookId, pageId, dirty, onDone }) {
  const queryClient = useQueryClient();
  const key = ["pictures", bookId, pageId];
  const thread = useQuery({
    queryKey: key,
    queryFn: () => api(`/books/${bookId}/pages/${pageId}/pictures`),
  });
  const estimate = useQuery({
    queryKey: ["estimate", bookId],
    queryFn: () => api(`/books/${bookId}/estimate`),
  });
  const [note, setNote] = useState("");
  const [mode, setMode] = useState("change");
  const [ok, setOk] = useState(false);
  const versions = thread.data ?? [];
  const current = versions.find((v) => v.current);
  const done = (data) => {
    ["usage", "book", "assets", "estimate"].forEach((k) =>
      queryClient.invalidateQueries({ queryKey: [k, bookId] }),
    );
    queryClient.invalidateQueries({ queryKey: key });
    onDone(data);
  };
  const send = useMutation({
    mutationFn: () =>
      api(`/books/${bookId}/pages/${pageId}/redraw`, {
        method: "POST",
        body: { approveBudget: true, instruction: note, mode },
      }),
    onSuccess: (data) => {
      setNote("");
      setOk(false);
      done(data);
    },
  });
  const back = useMutation({
    mutationFn: (assetId) =>
      api(`/books/${bookId}/pages/${pageId}/picture`, {
        method: "POST",
        body: { assetId },
      }),
    onSuccess: done,
  });
  const needsNote = mode === "change" && !note.trim();
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Picture chat</p>
      <p className="text-xs text-muted">
        Tell Miraboo what to change in this page's picture. The old picture is
        kept, so you can always go back.
      </p>
      <ol
        className="max-h-72 space-y-2 overflow-y-auto"
        aria-label="Pictures on this page"
      >
        {versions.map((v, i) => (
          <li
            key={v.id}
            className={cx(
              "flex gap-2 rounded-xl border p-2",
              v.current ? "border-brand bg-white" : "border-line bg-cream",
            )}
          >
            <img
              src={`/api/v1/assets/${v.id}/file`}
              alt={`Picture ${i + 1}`}
              className="h-16 w-16 shrink-0 rounded-md bg-white object-contain"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold">
                {CHAT_SOURCE[v.source] ?? "Picture"}
                {v.current && (
                  <span className="ml-1 text-brand-dark">· on the page</span>
                )}
              </p>
              {v.instruction && (
                <p className="break-words text-xs text-muted">
                  “{v.instruction}”
                </p>
              )}
              {!v.current && (
                <button
                  type="button"
                  disabled={dirty || back.isPending}
                  onClick={() => back.mutate(v.id)}
                  className="mt-1 text-xs font-semibold text-brand-dark underline disabled:opacity-50"
                >
                  Use this one
                </button>
              )}
            </div>
          </li>
        ))}
        {!versions.length && !thread.isPending && (
          <li className="text-xs text-muted">This page has no picture yet.</li>
        )}
      </ol>
      <ErrorNote error={thread.error ?? back.error} />
      <div className="rounded-xl bg-cream p-3">
        <div
          role="group"
          aria-label="What to do"
          className="grid grid-cols-2 gap-1 rounded-lg bg-white p-1 text-xs font-semibold"
        >
          {[
            ["change", "Change this picture"],
            ["new", "Draw a new one"],
          ].map(([k, label]) => (
            <button
              type="button"
              key={k}
              aria-pressed={mode === k}
              disabled={k === "change" && !current}
              onClick={() => setMode(k)}
              className={cx(
                "rounded-md px-2 py-1.5 disabled:opacity-40",
                mode === k ? "bg-brand text-white" : "text-muted",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          rows={3}
          aria-label="What should change in the picture"
          placeholder={
            mode === "change"
              ? "For example: make the cow smaller, add a barn behind it"
              : "Optional: a different pose, at night, closer up…"
          }
          className="mt-2 w-full resize-none rounded-md border border-line bg-white px-2 py-1.5 text-xs"
        />
        <p className="mt-1 text-xs text-muted">
          {estimate.data?.priced ? (
            <>
              About{" "}
              <strong className="text-ink">
                {usd(estimate.data?.imageUsd)}
              </strong>{" "}
              for one picture. The words and layout stay.
            </>
          ) : (
            "Demo mode: free."
          )}
        </p>
        {dirty && (
          <p className="mt-1 text-xs text-[#7a5a00]">
            Your changes are saving. Try again in a moment.
          </p>
        )}
        <label className="mt-2 flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5 accent-[#2c9b76]"
            checked={ok}
            onChange={(e) => setOk(e.target.checked)}
          />{" "}
          <span>I approve this cost.</span>
        </label>
        <Button
          variant="soft"
          className="mt-2 w-full !py-1.5"
          disabled={!ok || dirty || needsNote}
          busy={send.isPending}
          onClick={() => send.mutate()}
        >
          {mode === "change" ? "Change the picture" : "Draw a new one"}
        </Button>
        <ErrorNote error={send.error} />
      </div>
    </div>
  );
}

export function LayoutsTool({ scene, onApply, onReset, resetting }) {
  const ok = canLayout(scene);
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Layouts</p>
      {ok ? (
        <div className="grid gap-2">
          {LAYOUTS.map((l) => (
            <button
              type="button"
              key={l.key}
              onClick={() => onApply(l.key)}
              className="rounded-xl border border-line bg-white px-3 py-2.5 text-left hover:border-brand"
            >
              <span className="block text-sm font-semibold">{l.name}</span>
              <span className="block text-xs text-muted">{l.hint}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted">
          Layouts work on pages with a picture and words. Pages with an exercise
          keep the layout the exercise needs.
        </p>
      )}
      <Section title="Start over">
        <Button
          variant="ghost"
          className="w-full !py-1.5"
          busy={resetting}
          onClick={onReset}
        >
          Reset this page's layout
        </Button>
        <p className="text-xs text-muted">
          Puts the page back the way Miraboo laid it out. Your moves and size
          changes are lost; the words and pictures stay.
        </p>
      </Section>
    </div>
  );
}

export function PageTool({
  page,
  scene,
  onBackground,
  onAdd,
  onCopy,
  onDelete,
  canDelete,
  busy,
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold">This page</p>
      <ColorField
        name="Page colour"
        value={scene.background}
        onChange={onBackground}
      />
      <p className="text-xs text-muted">
        {page.type.replaceAll("_", " ").toLowerCase()} · {scene.widthMm} by{" "}
        {scene.heightMm} mm. The page size is the same for the whole book.
      </p>
      <Section title="Pages">
        <div className="grid gap-1.5">
          <Button
            variant="ghost"
            className="!py-1.5"
            disabled={busy}
            onClick={() => onAdd("BLANK")}
          >
            Add a blank page after this
          </Button>
          <Button
            variant="ghost"
            className="!py-1.5"
            disabled={busy}
            onClick={() => onAdd("PICTURE")}
          >
            Add a picture page after this
          </Button>
          <Button
            variant="ghost"
            className="!py-1.5"
            disabled={busy || !canDelete}
            onClick={onCopy}
          >
            Copy this page
          </Button>
          <Button
            variant="danger"
            className="!py-1.5"
            disabled={busy || !canDelete}
            onClick={onDelete}
          >
            Delete this page
          </Button>
        </div>
        {!canDelete && (
          <p className="text-xs text-muted">
            Covers can be changed but not copied or deleted.
          </p>
        )}
      </Section>
    </div>
  );
}

export function ChecksTool({ findings, dirty, total }) {
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Checks for this page</p>
      {dirty && (
        <p className="text-xs text-muted">
          Saving. The checks refresh after each save.
        </p>
      )}
      {!findings.length ? (
        <p className="text-xs text-brand-dark">Nothing to fix on this page.</p>
      ) : (
        <ul className="space-y-1.5">
          {findings.map((f, i) => (
            <li key={i} className="flex gap-2 text-xs">
              <Badge tone={f.severity === "CRITICAL" ? "bad" : "warn"}>
                {f.severity === "CRITICAL" ? "Fix" : "Look"}
              </Badge>
              <span>{f.message}</span>
            </li>
          ))}
        </ul>
      )}
      {total != null && (
        <p className="border-t border-line pt-3 text-xs text-muted">
          Whole book: {total.critical} to fix, {total.warnings} to look at.
        </p>
      )}
    </div>
  );
}

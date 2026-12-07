"use client";
import { cx } from "@/components/ui";
import { SWATCHES } from "@/lib/elements";

const ICONS = {
  select: <path d="M5 3l14 7-6 2-2 6z" />,
  text: <path d="M5 6V4h14v2M12 4v16M9 20h6" />,
  shapes: (
    <>
      <path d="M3 3h9v9H3z" />
      <circle cx="16.5" cy="16.5" r="4.5" />
    </>
  ),
  pictures: (
    <>
      <path d="M3 5h18v14H3z" />
      <path d="M3 16l5-5 4 4 3-3 6 6" />
    </>
  ),
  chat: <path d="M4 4h16v12H9l-5 4z" />,
  layouts: <path d="M3 3h18v18H3zM3 9h18M9 9v12" />,
  page: <path d="M6 2h9l5 5v15H6zM15 2v5h5" />,
  checks: <path d="M5 12l5 5L20 7" />,
  undo: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  redo: <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
  grid: <path d="M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18" />,
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  copy: (
    <>
      <path d="M9 9h11v11H9z" />
      <path d="M5 15H4V4h11v1" />
    </>
  ),
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  up: <path d="M12 19V5M5 12l7-7 7 7" />,
  down: <path d="M12 5v14M5 12l7 7 7-7" />,
  back: <path d="M15 5l-7 7 7 7" />,
};

export const Icon = ({ name, className = "h-5 w-5" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {ICONS[name]}
  </svg>
);

/** A small square icon button with a text label for screen readers and tooltips. */
export function IconButton({ icon, label, active, className, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cx(
        "inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink transition-colors hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-35",
        active && "bg-brand-soft text-brand-dark",
        className,
      )}
    >
      <Icon name={icon} className="h-[18px] w-[18px]" />
    </button>
  );
}

export function NumberField({ name, value, onChange, step = 1, min, max }) {
  return (
    <label className="block text-xs text-muted">
      {name}
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number.isFinite(value) ? Math.round(value * 10) / 10 : ""}
        onChange={(e) =>
          e.target.value !== "" && onChange(Number(e.target.value))
        }
        className="mt-0.5 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-ink"
      />
    </label>
  );
}

/** Colour swatches plus the browser's own colour picker. Values are always #RRGGBB. */
export function ColorField({ name, value, onChange, allowNone = false }) {
  const current = (value ?? "").toUpperCase();
  return (
    <div>
      <p className="text-xs text-muted">{name}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {allowNone && (
          <button
            type="button"
            aria-label={`${name}: none`}
            onClick={() => onChange(undefined)}
            className={cx(
              "h-6 w-6 rounded-full border text-[10px] leading-none text-muted",
              !value ? "border-brand ring-2 ring-brand/40" : "border-line",
            )}
          >
            none
          </button>
        )}
        {SWATCHES.map((c) => (
          <button
            type="button"
            key={c}
            aria-label={`${name} ${c}`}
            onClick={() => onChange(c)}
            className={cx(
              "h-6 w-6 rounded-full border",
              current === c
                ? "border-brand ring-2 ring-brand/40"
                : "border-line",
            )}
            style={{ background: c }}
          />
        ))}
        <input
          type="color"
          aria-label={`${name}, pick any colour`}
          value={value ?? "#000000"}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-6 w-8 cursor-pointer rounded border border-line bg-white p-0"
        />
      </div>
    </div>
  );
}

export function Toggle({ label, on, onClick, children, className }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        "inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-sm",
        on
          ? "border-brand bg-brand-soft text-brand-dark"
          : "border-line bg-white hover:bg-ink/5",
        className,
      )}
    >
      {children}
    </button>
  );
}

export const Section = ({ title, children }) => (
  <div className="space-y-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
    {title && (
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
        {title}
      </p>
    )}
    {children}
  </div>
);

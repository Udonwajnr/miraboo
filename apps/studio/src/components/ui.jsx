"use client";

const cx = (...parts) => parts.filter(Boolean).join(" ");

export function Button({ variant = "primary", className, busy, children, ...props }) {
  const styles = {
    primary: "bg-brand text-white hover:bg-brand-dark disabled:bg-brand/50",
    soft: "bg-brand-soft text-brand-dark hover:bg-brand/20 disabled:opacity-50",
    ghost: "bg-transparent text-ink hover:bg-ink/5 border border-line disabled:opacity-50",
    danger: "bg-coral-soft text-[#9b2c24] hover:bg-coral/30 disabled:opacity-50",
  };
  return (
    <button
      {...props}
      disabled={props.disabled || busy}
      className={cx("inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed", styles[variant], className)}
    >
      {busy && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
}

export const Card = ({ className, children, ...props }) => (
  <section {...props} className={cx("rounded-2xl border border-line bg-paper p-5 shadow-[0_1px_0_rgba(30,43,38,0.03)]", className)}>{children}</section>
);

const TONES = {
  neutral: "bg-ink/5 text-muted",
  good: "bg-brand-soft text-brand-dark",
  warn: "bg-sun/30 text-[#7a5a00]",
  bad: "bg-coral-soft text-[#9b2c24]",
  info: "bg-sky/25 text-[#245a86]",
};
export const Badge = ({ tone = "neutral", children }) => (
  <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", TONES[tone])}>{children}</span>
);

export const Spinner = ({ className = "h-5 w-5" }) => (
  <svg className={cx("animate-spin", className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

export const inputClass = "w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm placeholder:text-muted/70 focus:border-brand";

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const ErrorNote = ({ error }) =>
  error ? (
    <p role="alert" className="rounded-xl bg-coral-soft px-4 py-3 text-sm text-[#9b2c24]">{error.message ?? String(error)}</p>
  ) : null;

export const Empty = ({ title, children }) => (
  <div className="rounded-2xl border border-dashed border-line px-6 py-10 text-center">
    <p className="font-display text-lg">{title}</p>
    {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}
  </div>
);

export const STATUS_TONE = { DRAFT: "neutral", GENERATING: "info", EDITING: "good", APPROVED: "good", PUBLISHED: "good" };
export const STATUS_LABEL = { DRAFT: "Draft", GENERATING: "Making it", EDITING: "Ready to review", APPROVED: "Approved", PUBLISHED: "Published" };
export { cx };

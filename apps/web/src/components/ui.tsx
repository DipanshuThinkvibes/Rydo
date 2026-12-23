import type { ButtonHTMLAttributes, InputHTMLAttributes } from "react";
import { Icon, type IconName } from "@/components/icons";

type Variant = "primary" | "lime" | "ghost" | "danger" | "soft";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-ink-2 shadow-[0_6px_16px_rgba(11,20,38,.18)]",
  lime: "bg-lime text-ink hover:bg-lime-hover shadow-[0_6px_16px_rgba(140,190,40,.28)]",
  ghost: "bg-white text-ink border-[1.5px] border-line-strong hover:border-ink",
  danger: "bg-danger text-white hover:bg-red-700",
  soft: "bg-surface-2 text-ink hover:bg-line",
};

export function Button({ variant = "primary", loading = false, className = "", children, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-extrabold transition-all duration-150 active:scale-[.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${variants[variant]} ${className}`}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} />;
}

const fieldBase = "h-12 rounded-2xl border-[1.5px] border-line-strong bg-surface px-4 text-base font-semibold outline-none transition-colors focus:border-ink focus:bg-white";
export const fieldClass = fieldBase;

export function Input({ label, error, id, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-bold">
        {label}
      </label>
      <input id={id} {...props} className={fieldBase} />
      {error && <span className="text-sm font-semibold text-danger">{error}</span>}
    </div>
  );
}

export function Select({ label, id, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-bold">
        {label}
      </label>
      <select id={id} {...props} className={`${fieldBase} px-3`}>
        {children}
      </select>
    </div>
  );
}

export function Textarea({ label, error, id, hint, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-bold">
        {label}
      </label>
      <textarea id={id} rows={4} {...props} className={`${fieldBase} h-auto resize-y py-3`} />
      {hint && <span className="text-xs text-muted">{hint}</span>}
      {error && <span className="text-sm font-semibold text-danger">{error}</span>}
    </div>
  );
}

const CARD_TONE = { lime: "bg-lime text-ink chip-lime", blue: "bg-[#DCE6FF] text-[#1E3A8A]", violet: "bg-[#EDE9FE] text-[#5B21B6]", orange: "bg-[#FFEDD5] text-[#9A3412]", neutral: "bg-white/10 text-lime" } as const;

/**
 * A white card. Give it a title (and an icon) and it gets the dark header band used across RYDO;
 * the className then styles the body under the band.
 */
export function Card({ children, className = "", title, sub, icon, tone = "neutral", aside }: { children: React.ReactNode; className?: string; title?: React.ReactNode; sub?: React.ReactNode; icon?: IconName; tone?: keyof typeof CARD_TONE; aside?: React.ReactNode }) {
  if (!title) return <div className={`rounded-[24px] bg-white p-5 shadow-soft ring-1 ring-line/70 ${className}`}>{children}</div>;
  return (
    <section className="overflow-hidden rounded-[26px] bg-white shadow-soft ring-1 ring-line/70">
      <div className="relative flex flex-wrap items-center gap-3 overflow-hidden bg-ink px-5 py-4 text-white">
        <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-32 w-32 rounded-full bg-lime/20 blur-3xl" />
        {icon && <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${CARD_TONE[tone]}`}><Icon name={icon} size={18} /></span>}
        <div className="relative min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold leading-tight">{title}</h2>
          {sub && <p className="mt-1 text-sm font-semibold text-[#C7D0E0]">{sub}</p>}
        </div>
        {aside && <div className="relative">{aside}</div>}
      </div>
      <div className={`p-5 ${className}`}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="relative flex animate-rise flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[28px] bg-ink px-6 py-6 text-white shadow-lift sm:px-7">
      <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-lime/20 blur-3xl" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-[#2563eb]/20 blur-3xl" />
      <div className="relative min-w-0">
        <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-[24px]">{title}</h1>
        {sub && <p className="mt-1 max-w-2xl text-sm text-[#B8C2D6]">{sub}</p>}
      </div>
      {action && <div className="relative rounded-2xl bg-white p-1.5 text-ink shadow-soft">{action}</div>}
    </div>
  );
}

export function Notice({ tone, children, onClose }: { tone: "error" | "ok"; children: React.ReactNode; onClose?: () => void }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex animate-rise items-start gap-3 rounded-2xl px-4 py-3 text-sm font-semibold ${tone === "error" ? "bg-red-50 text-danger" : "bg-success-bg text-success"}`}
    >
      <Icon name={tone === "error" ? "alert" : "check"} size={18} className="mt-px" />
      <span className="flex-1">{children}</span>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss" className="-m-1 rounded-lg p-1 opacity-70 hover:opacity-100">
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  );
}

/**
 * Badge text reads as a label: "in_progress" → "In progress", "main" → "Main". Text with a dot (an email domain such as
 * acme.test) is left as it is.
 */
const asLabel = (s: string) => (s.includes(".") ? s : (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, " "));
function labelChildren(children: React.ReactNode): React.ReactNode {
  if (typeof children === "string") return asLabel(children);
  if (Array.isArray(children) && typeof children[0] === "string") return [asLabel(children[0]), ...children.slice(1)];
  return children;
}

export type BadgeTone = "success" | "warning" | "neutral" | "ink" | "lime" | "info" | "danger" | "orange" | "violet";

export function Badge({ tone, children, dot = false }: { tone: BadgeTone; children: React.ReactNode; dot?: boolean }) {
  const tones = {
    success: "bg-success-bg text-success",
    warning: "bg-warning-bg text-warning",
    neutral: "bg-surface-2 text-ink",
    ink: "bg-ink text-white",
    lime: "bg-lime text-ink chip-lime",
    info: "bg-[#DCE6FF] text-[#1E3A8A]",
    danger: "bg-[#fee2e2] text-danger",
    orange: "bg-[#FFEDD5] text-[#9A3412]",
    violet: "bg-[#EDE9FE] text-[#5B21B6]",
  };
  return (
    <span className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-extrabold ${tones[tone]}`}>
      {dot && (
        <span className="relative flex h-2 w-2">
          <span className="absolute inset-0 animate-ping-soft rounded-full bg-current" />
          <span className="relative h-2 w-2 rounded-full bg-current" />
        </span>
      )}
      {labelChildren(children)}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton rounded-2xl ${className}`} />;
}

/** On/off switch with a visible label. */
export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-1">
      <span className="flex flex-col">
        <span className="text-sm font-bold">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative h-7 w-12 shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-ink peer-focus-visible:ring-2 peer-focus-visible:ring-lime peer-focus-visible:ring-offset-2 after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5 peer-checked:after:bg-lime" />
    </label>
  );
}

/** Segmented choice (one of a few). */
/** Choose one option from a picklist (filters, status, period…). Shows the label, then the choice. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="h-11 cursor-pointer appearance-none rounded-2xl border-[1.5px] border-line-strong bg-white py-0 pl-4 pr-10 text-sm font-extrabold text-ink outline-none transition-colors hover:border-ink focus:border-ink"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute right-3.5 text-muted"><path d="m6 9 6 6 6-6" /></svg>
    </label>
  );
}

/** Number stepper for small counts like seats. */
export function Stepper({ value, onChange, min = 1, max = 4, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="flex items-center gap-1 rounded-2xl bg-surface-2 p-1" role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)} className="flex h-9 w-9 items-center justify-center rounded-xl bg-white shadow-soft disabled:opacity-40">
        <Icon name="minus" size={16} />
      </button>
      <span className="w-8 text-center font-extrabold tabular-nums" aria-live="polite">{value}</span>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)} className="flex h-9 w-9 items-center justify-center rounded-xl bg-white shadow-soft disabled:opacity-40">
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}

/** Circular score / progress ring. */
export function Ring({ value, size = 52, stroke = 5, tone = "ink", children }: { value: number; size?: number; stroke?: number; tone?: "ink" | "lime" | "orange"; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = { ink: "#0B1426", lime: "#8CC63F", orange: "#EA580C" }[tone];
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEF1F5" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(1, value)))} className="transition-[stroke-dashoffset] duration-700 ease-out" />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">{children}</span>
    </span>
  );
}

export function Avatar({ name, tone = "sky", size = 44, photoUrl, verified = false }: { name: string; tone?: "sky" | "orange" | "lime" | "ink"; size?: number; photoUrl?: string | null; verified?: boolean }) {
  const tones = { sky: "bg-[#DCE6FF] text-[#1E3A8A]", orange: "bg-[#FFEDD5] text-[#9A3412]", lime: "bg-lime text-ink", ink: "bg-ink text-lime" };
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt={`Photo of ${name}`} className="h-full w-full rounded-full object-cover" />
      ) : (
        <span aria-hidden="true" className={`flex h-full w-full items-center justify-center rounded-full font-extrabold ${tones[tone]}`} style={{ fontSize: size * 0.36 }}>{letters}</span>
      )}
      {verified && <span aria-label="Verified" title="Verified" className="absolute -right-1 -top-1 flex items-center justify-center rounded-full border-2 border-white bg-[#2563EB] text-white shadow-sm" style={{ width: Math.max(16, size * 0.34), height: Math.max(16, size * 0.34) }}><Icon name="check" size={Math.max(9, size * 0.2)} /></span>}
    </span>
  );
}

export function EmptyState({ icon, title, children }: { icon: Parameters<typeof Icon>[0]["name"]; title: string; children?: React.ReactNode }) {
  return (
    <div className="relative flex animate-rise flex-col items-center gap-3 overflow-hidden rounded-[24px] bg-gradient-to-b from-white to-surface px-6 py-12 text-center ring-1 ring-line/70">
      <span aria-hidden="true" className="pointer-events-none absolute -top-16 left-1/2 h-40 w-40 -translate-x-1/2 rounded-full bg-lime/30 blur-3xl" />
      <span className="relative flex h-16 w-16 items-center justify-center rounded-3xl bg-ink text-lime shadow-lift"><Icon name={icon} size={26} /></span>
      <p className="relative text-lg font-extrabold">{title}</p>
      {children && <p className="relative max-w-sm text-sm text-muted">{children}</p>}
    </div>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-lime shadow-[0_6px_16px_rgba(140,190,40,.35)]">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0B1426" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="6" cy="18" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" />
        </svg>
      </span>
      <span className={`text-lg font-extrabold tracking-[3px] ${light ? "text-white" : ""}`}>RYDO</span>
    </span>
  );
}

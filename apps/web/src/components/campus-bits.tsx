"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { useNow } from "@/lib/use-now";
import { MapView } from "@/components/map/map-view";
import type { CampusAddOn, OrgKind } from "@rydo/shared";
import type { LicenseRow } from "@/lib/licenses";

/* Small pieces the RYDO Campus office screens share. */

export interface CampusBus {
  id: string;
  number: string;
  plateNumber: string;
  seats: number;
  hasCctv: boolean;
  hasGps: boolean;
  gpsDeviceId: string | null;
  gps: { lat: number; lng: number; speedKph: number | null; heading: number | null; seenAt: string | null } | null;
  inWorkshop: boolean;
  fitnessUntil: string | null;
  insuranceUntil: string | null;
  permitUntil: string | null;
  pucUntil: string | null;
  papers: { key: string; label: string; until: string | null; daysLeft: number | null; state: "OK" | "DUE_SOON" | "EXPIRED" | "MISSING" }[];
  problems: string[];
  routes: { id: string; name: string }[];
}
export interface CampusStaff {
  id: string;
  kind: "DRIVER" | "ATTENDANT";
  name: string;
  phone: string;
  email: string | null;
  hasSignIn: boolean;
  policeCheck: "PENDING" | "VERIFIED" | "FAILED";
  idProofType: "AADHAAR" | "PAN" | "PASSPORT" | "VOTER_ID" | "DRIVING_LICENCE" | "OTHER" | null;
  idProofNumber: string | null;
  idProofUrl: string | null;
  licenceNumber: string | null;
  licenceUntil: string | null;
  onLeaveFrom: string | null;
  onLeaveUntil: string | null;
  onLeaveToday: boolean;
  active: boolean;
  problems: string[];
  routes: { id: string; name: string }[];
}
export interface CampusStop {
  id: string;
  position: number;
  name: string;
  landmark: string | null;
  lat: number;
  lng: number;
  pickupTime: string;
  dropTime: string;
  monthlyFee: number | null;
  students: number;
}
export interface CampusRoute {
  id: string;
  name: string;
  active: boolean;
  students: number;
  seats: number | null;
  bus: { id: string; number: string; plateNumber: string; seats: number } | null;
  driver: { id: string; name: string; phone: string } | null;
  attendant: { id: string; name: string; phone: string } | null;
  ready: boolean;
  problems: string[];
  stops: CampusStop[];
}
export interface Guardian {
  id: string;
  name: string;
  relation: string;
  email: string;
  phone: string | null;
  isPrimary: boolean;
  status: "INVITED" | "PENDING" | "APPROVED" | "REMOVED";
  joined: boolean;
}
export interface CampusStudent {
  id: string;
  admissionNo: string;
  name: string;
  className: string;
  section: string | null;
  transport: "ACTIVE" | "STOPPED";
  staffNote: string | null;
  stop: { id: string; name: string; pickupTime: string; dropTime: string } | null;
  route: { id: string; name: string } | null;
  needsHandoverCode: boolean;
  guardians: Guardian[];
  pickups: { id: string; name: string; relation: string; phone: string; approved: boolean }[];
}

/** One school or college in the RYDO owner console (counts only). */
export interface Institute {
  id: string;
  name: string;
  slug: string;
  kind: OrgKind;
  status: string;
  contact: { name: string | null; email: string | null };
  createdAt: string;
  goLiveAt: string | null;
  license:
    | { state: "NONE" }
    | { state: Exclude<LicenseRow["state"], "NONE">; startsAt: string; expiresAt: string | null; daysLeft: number | null; seatLimit: number | null; vehicleLimit: number | null; addOns: CampusAddOn[]; statusReason: string | null };
  counts: { students: number; buses: number; routes: number; parents: number };
}

/** Runs an action, then reloads; keeps the message and the field errors for the form. */
export function useRunner(reload: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const run = useCallback(
    async (fn: () => Promise<unknown>, ok: string) => {
      setBusy(true);
      setFields({});
      setMsg(undefined);
      try {
        await fn();
        await reload();
        setMsg({ tone: "ok", text: ok });
        return true;
      } catch (e) {
        if (e instanceof RequestError) {
          setFields(e.fields ?? {});
          setMsg({ tone: "error", text: e.message });
        } else setMsg({ tone: "error", text: "Something went wrong. Please try again." });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );
  return { busy, msg, setMsg, fields, run };
}

/** Who may change what. The principal only looks. */
export function useCampusRoles() {
  const { can } = useSession();
  return { transport: can("ORG_ADMIN", "TRANSPORT_INCHARGE"), students: can("ORG_ADMIN", "TRANSPORT_INCHARGE", "FRONT_OFFICE") };
}

/** Shown instead of a Campus page when the institute has no valid Campus licence. */
export function CampusGate({ children }: { children: React.ReactNode }) {
  const { org, features } = useSession();
  if (!org) return <p className="text-muted">Choose an institute first.</p>;
  if (!features.campus)
    return (
      <EmptyState icon="alert" title="RYDO Campus is not active">
        The Campus licence for {org.organization.name} is not active. Ask your admin to contact RYDO.
      </EmptyState>
    );
  return <>{children}</>;
}

export function PaperChip({ label, state, until, daysLeft }: { label: string; state: string; until: string | null; daysLeft: number | null }) {
  if (state === "MISSING") return <Badge tone="danger">{label}: missing</Badge>;
  if (state === "EXPIRED") return <Badge tone="danger">{label}: expired {until}</Badge>;
  if (state === "DUE_SOON") return <Badge tone="warning">{label}: {daysLeft} days left</Badge>;
  return <Badge tone="success">{label} ✓ {until}</Badge>;
}

export function Problems({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-col gap-1 rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-danger">
      {items.map((p) => (
        <li key={p} className="flex items-start gap-2">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          {p}
        </li>
      ))}
    </ul>
  );
}

export function StatTile({ label, value, hint, href }: { label: string; value: React.ReactNode; hint?: string; href?: string }) {
  const body = (
    <>
      <span className="text-xs font-extrabold uppercase tracking-[1.5px] text-muted">{label}</span>
      <span className="text-3xl font-extrabold">{value}</span>
      {hint && <span className="text-xs font-semibold text-muted">{hint}</span>}
    </>
  );
  const cls = "flex flex-col gap-1 rounded-[20px] border border-line/70 bg-white p-4 shadow-soft";
  return href ? <Link href={href} className={`${cls} transition-colors hover:border-ink`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** A plain checkbox row with a label (forms). */
export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-3 text-sm font-bold">
      <input type="checkbox" className="h-5 w-5 accent-[#0B1426]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Reads a CSV file the simple way: first row is the header; quoted fields may contain commas and doubled quotes. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  const [head, ...body] = rows;
  if (!head) return [];
  const keys = head.map((h) => h.trim().replace(/^﻿/, ""));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

/* ───────────── Prototype look (RYDO Campus spec, 9 Dec 2026) ─────────────
   Navy ink, lime accent, rounded cards, coloured status chips, SVG route maps. */

/** One colour per route, used on maps, legends and seat bars. */
export const ROUTE_COLORS = ["#2563eb", "#ea580c", "#16a34a", "#9333ea", "#0891b2", "#db2777", "#ca8a04", "#4f46e5"];
export const routeColor = (i: number) => ROUTE_COLORS[((i % ROUTE_COLORS.length) + ROUTE_COLORS.length) % ROUTE_COLORS.length];

const TZ = "Asia/Kolkata";
/** "Morning run", "School hours", "Afternoon run" or "After school", from the clock. */
function runOf(d: Date) {
  const hm = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TZ }).format(d).replace(":", ""));
  if (hm >= 600 && hm < 900) return { label: "Morning run", live: true };
  if (hm >= 900 && hm < 1330) return { label: "School hours", live: false };
  if (hm >= 1330 && hm < 1600) return { label: "Afternoon run", live: true };
  return { label: "After school", live: false };
}

/**
 * Top of every Campus page, like the prototype: dark hero with the title and "Persona · Name at School",
 * then a strip with the Campus licence, the date and time, and which run is on.
 */
export function CampusHero({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  const { me, org, can } = useSession();
  const now = useNow(30_000);
  const d = new Date(now);
  const run = runOf(d);
  const when = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(d);
  const lic = org?.organization.licenses?.find((l) => l.product === "CAMPUS");
  const persona = can("TRANSPORT_INCHARGE") ? "Transport in-charge" : can("PRINCIPAL") ? "Principal" : can("FRONT_OFFICE") ? "Front office" : can("ACCOUNTS") ? "Accounts" : "School admin";
  const licTone = !lic || lic.state !== "ACTIVE" ? "danger" : lic.daysLeft !== null && lic.daysLeft <= 30 ? "warning" : "success";
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title={title} sub={sub ?? `${persona} · ${me?.user.name ?? ""} at ${org?.organization.name ?? ""}`} action={action} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={licTone} dot={licTone === "success"}>
          {!lic || lic.state !== "ACTIVE" ? "Campus licence not active" : lic.daysLeft !== null && lic.daysLeft <= 30 ? `Campus licence ends in ${lic.daysLeft} days` : "Campus licence active"}
        </Badge>
        <Badge tone="neutral">
          <Icon name="clock" size={14} /> {when}
        </Badge>
        <Badge tone={run.live ? "lime" : "info"} dot={run.live}>{run.label}</Badge>
      </div>
    </div>
  );
}

type TileTone = "white" | "lime" | "amber" | "red" | "ink";
const TILE_TONE: Record<TileTone, { box: string; icon: string; sub: string }> = {
  white: { box: "bg-white ring-1 ring-line/70", icon: "bg-surface-2 text-ink", sub: "text-muted" },
  lime: { box: "bg-lime text-ink", icon: "bg-ink text-lime", sub: "text-ink/70" },
  amber: { box: "bg-warning-bg text-warning ring-1 ring-[#fde68a]", icon: "bg-white text-warning", sub: "text-warning/80" },
  red: { box: "bg-red-50 text-danger ring-1 ring-[#fecaca]", icon: "bg-white text-danger", sub: "text-danger/80" },
  ink: { box: "bg-ink text-white", icon: "bg-white/10 text-lime", sub: "text-[#B8C2D6]" },
};

/** Dashboard tile: icon, big number, name and a short line under it. */
export function Tile({ icon, label, value, sub, tone = "white", href, delay = 0, loading = false }: { icon: IconName; label: string; value: React.ReactNode; sub?: string; tone?: TileTone; href?: string; delay?: number; loading?: boolean }) {
  const t = TILE_TONE[tone];
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${t.icon}`}><Icon name={icon} size={18} /></span>
        {href && <Icon name="arrowRight" size={16} className="opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-80" />}
      </span>
      {loading ? <span className="skeleton h-9 w-20 rounded-lg" /> : <span className="text-3xl font-extrabold tabular-nums leading-none">{value}</span>}
      <span className="text-sm font-extrabold">{label}</span>
      {sub && <span className={`text-xs font-semibold ${t.sub}`}>{sub}</span>}
    </>
  );
  const cls = `group flex animate-rise flex-col gap-2 rounded-[22px] p-4 shadow-soft ${t.box}`;
  return href ? (
    <Link href={href} style={{ animationDelay: `${delay}ms` }} className={`${cls} transition-transform hover:-translate-y-0.5`}>
      {body}
    </Link>
  ) : (
    <div style={{ animationDelay: `${delay}ms` }} className={cls}>{body}</div>
  );
}

/** A thin progress bar (seats used, setup done). Red when over 100%. */
export function Bar({ value, max, color = "#0B1426", label }: { value: number; max: number; color?: string; label?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const over = max > 0 && value > max;
  return (
    <span className="flex items-center gap-2" aria-label={label ?? `${value} of ${max}`}>
      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2">
        <span className="block h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${pct}%`, background: over ? "#dc2626" : color }} />
      </span>
      <span className={`w-16 shrink-0 text-right text-xs font-extrabold tabular-nums ${over ? "text-danger" : ""}`}>{max > 0 ? `${value}/${max}` : value}</span>
    </span>
  );
}

/** Pill buttons for 2–4 choices (Morning / Afternoon, Drivers / Attendants). */
export function PillTabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-2xl bg-surface-2 p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)} className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-sm font-extrabold transition-all ${on ? "bg-ink text-white shadow-soft" : "text-muted hover:text-ink"}`}>
            {o.label}
            {o.count !== undefined && <span className={`rounded-full px-1.5 text-xs ${on ? "bg-lime text-ink" : "bg-white text-ink"}`}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Small round icon used in alert and to-do rows. */
export function RowIcon({ icon, tone }: { icon: IconName; tone: "red" | "amber" | "blue" | "lime" | "neutral" }) {
  const t = { red: "bg-red-50 text-danger", amber: "bg-warning-bg text-warning", blue: "bg-[#DCE6FF] text-[#1E3A8A]", lime: "bg-lime text-ink chip-lime", neutral: "bg-surface-2 text-ink" }[tone];
  return <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${t}`}><Icon name={icon} size={18} /></span>;
}

/** Shared in-page modal for Campus add/edit forms. */
export function CampusModal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-[28px] bg-white shadow-2xl ring-1 ring-white/20">
        <div className="flex items-center gap-4 border-b border-line px-5 py-4 sm:px-6">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-lime text-ink"><Icon name="pencil" size={18} /></span>
          <span className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-extrabold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs font-semibold text-muted">{subtitle}</p>}
          </span>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-muted transition-colors hover:bg-ink hover:text-white"><Icon name="x" size={18} /></button>
        </div>
        <div className="overflow-y-auto p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}

export interface MapRouteData {
  id: string;
  name: string;
  color: string;
  stops: { id: string; name: string; lat: number; lng: number; position: number; students: number; time?: string }[];
}

/**
 * Route map drawn in SVG, as in the prototype: map ground, a few roads, one coloured line per route and its stops.
 * The selected route is drawn on top, thicker, with numbered stops. It shows where the routes go; live buses come
 * with the driver app.
 */
export function RouteMap({ routes, selectedId = null, onSelect, height = 340, numbered = true }: { routes: MapRouteData[]; selectedId?: string | null; onSelect?: (id: string) => void; height?: number; numbered?: boolean }) {
  const W = 800;
  const H = Math.round((W * height) / 520);
  const pts = routes.flatMap((r) => r.stops);
  if (pts.length > 0) {
    return (
      <div style={{ height }} className="overflow-hidden rounded-[20px] ring-1 ring-line/70">
        <MapView
          className="h-full w-full rounded-[20px]"
          routes={routes.map((r) => ({ id: r.id, path: r.stops.map((s) => ({ lat: s.lat, lng: s.lng })), active: r.id === selectedId }))}
          markers={routes.flatMap((r) => r.stops.map((s, i) => ({ id: `${r.id}:${s.id}`, at: { lat: s.lat, lng: s.lng }, kind: "pickup" as const, label: numbered && r.id === selectedId ? `${i + 1}. ${s.name}` : s.name, title: `${r.name} · ${i + 1}. ${s.name}${s.time ? ` · ${s.time}` : ""}` })))}
          focusId={selectedId}
          onSelect={(id) => onSelect?.(id.includes(":") ? id.split(":")[0] : id)}
          gesture="greedy"
        />
      </div>
    );
  }
  const geo = (() => {
    if (!pts.length) return null;
    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    let minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const padLat = Math.max((maxLat - minLat) * 0.15, 0.004);
    const padLng = Math.max((maxLng - minLng) * 0.15, 0.004);
    minLat -= padLat; maxLat += padLat; minLng -= padLng; maxLng += padLng;
    // Keep the map's proportions: stretch the shorter side so a kilometre looks the same both ways.
    const kx = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
    const spanX = (maxLng - minLng) * kx;
    const spanY = maxLat - minLat;
    const scale = Math.min(W / spanX, H / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = (H - spanY * scale) / 2;
    return (lat: number, lng: number) => ({ x: offX + (lng - minLng) * kx * scale, y: offY + (maxLat - lat) * scale });
  })();

  if (!geo) {
    return (
      <div className="flex items-center justify-center rounded-[20px] bg-surface-2 text-sm font-semibold text-muted" style={{ height }}>
        Add stops to see the route on the map.
      </div>
    );
  }
  const order = [...routes].sort((a, b) => (a.id === selectedId ? 1 : 0) - (b.id === selectedId ? 1 : 0));
  return (
    <div className="campus-map overflow-hidden rounded-[20px] ring-1 ring-line/70">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Map of ${routes.length === 1 ? routes[0].name : `${routes.length} routes`}`}>
        <rect width={W} height={H} className="campus-map-ground" />
        {/* Ambient roads: a light street grid and two main roads, for orientation only. */}
        {Array.from({ length: 9 }, (_, i) => (
          <line key={`v${i}`} x1={(i + 1) * (W / 10)} y1={0} x2={(i + 1) * (W / 10) + 30} y2={H} className="campus-map-road" strokeWidth={i % 3 === 1 ? 9 : 4} />
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <line key={`h${i}`} x1={0} y1={(i + 1) * (H / 6)} x2={W} y2={(i + 1) * (H / 6) - 24} className="campus-map-road" strokeWidth={i === 2 ? 10 : 4} />
        ))}
        <rect x={W * 0.62} y={H * 0.08} width={W * 0.12} height={H * 0.16} rx={14} className="campus-map-park" />
        <rect x={W * 0.08} y={H * 0.7} width={W * 0.14} height={H * 0.14} rx={14} className="campus-map-park" />
        {order.map((r) => {
          const sel = selectedId === null || r.id === selectedId;
          const p = r.stops.map((s) => geo(s.lat, s.lng));
          const d = p.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ");
          return (
            <g key={r.id} opacity={sel ? 1 : 0.35} style={{ cursor: onSelect ? "pointer" : undefined }} onClick={onSelect ? () => onSelect(r.id) : undefined}>
              <title>{r.name}</title>
              {p.length > 1 && <path d={d} fill="none" stroke="#fff" strokeWidth={r.id === selectedId ? 20 : 14} strokeLinecap="round" strokeLinejoin="round" />}
              {p.length > 1 && <path d={d} fill="none" stroke={r.color} strokeWidth={r.id === selectedId ? 12 : 8} strokeLinecap="round" strokeLinejoin="round" className="campus-map-line" />}
              {p.length > 0 && !(numbered && r.id === selectedId) && (
                <g transform={`translate(${p[0].x},${p[0].y - 24})`}>
                  <rect x={-(r.name.split(" ").slice(0, 2).join(" ").length * 4.2 + 12)} y={-14} width={r.name.split(" ").slice(0, 2).join(" ").length * 8.4 + 24} height={26} rx={13} fill={r.color} />
                  <text x={0} y={4} textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">{r.name.split(" ").slice(0, 2).join(" ")}</text>
                </g>
              )}
              {r.stops.map((s, i) => {
                const q = p[i];
                const big = numbered && r.id === selectedId;
                return (
                  <g key={s.id}>
                    <title>{`${r.name} · ${i + 1}. ${s.name}${s.time ? ` · ${s.time}` : ""} · ${s.students} students`}</title>
                    <circle cx={q.x} cy={q.y} r={big ? 19 : 9} fill="#fff" stroke={r.color} strokeWidth={big ? 5 : 4} />
                    {big && (
                      <text x={q.x} y={q.y + 6.5} textAnchor="middle" fontSize="18" fontWeight="800" fill="#0B1426">
                        {i + 1}
                      </text>
                    )}
                    {big && (
                      <text x={q.x > W * 0.65 ? q.x - 26 : q.x + 26} y={q.y + 7} textAnchor={q.x > W * 0.65 ? "end" : "start"} fontSize="21" fontWeight="800" className="campus-map-label">
                        {s.name}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Coloured route legend with a seat bar for each route. */
export function RouteLegend({ routes, selectedId, onSelect }: { routes: { id: string; name: string; color: string; students: number; seats: number | null; ready: boolean }[]; selectedId?: string | null; onSelect?: (id: string) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {routes.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onSelect?.(r.id)} className={`flex w-full flex-col gap-2 rounded-2xl px-3 py-2.5 text-left transition-colors ${selectedId === r.id ? "bg-surface-2 ring-1 ring-ink/10" : "hover:bg-surface-2"}`}>
            <span className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: r.color }} />
              <span className="flex-1 truncate text-sm font-extrabold">{r.name}</span>
              {r.ready ? <Badge tone="success">Ready</Badge> : <Badge tone="warning">Cannot run</Badge>}
            </span>
            <Bar value={r.students} max={r.seats ?? 0} color={r.color} label={`${r.students} students${r.seats ? ` for ${r.seats} seats` : ""}`} />
          </button>
        </li>
      ))}
    </ul>
  );
}

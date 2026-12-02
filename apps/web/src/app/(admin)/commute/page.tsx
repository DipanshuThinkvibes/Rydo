"use client";

import { useCallback, useEffect, useState } from "react";
import type { CommuteDayView, LegState, Place } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { dayChip, fmtTime } from "@/lib/format";
import { Avatar, Badge, Button, Card, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PlaceField, useOffices } from "@/components/trip-bits";

type Msg = { tone: "ok" | "error"; text: string } | undefined;
interface Wait { id: string; status: "WAITING" | "NOTIFIED" | "MATCHED" | "EXPIRED"; criteria: { date: string; fromTime: string; toTime: string; pickup: Place; drop: Place; leg?: string }; expiresAt: string }
interface Fav { membershipId: string; name: string; rating: number | null; ridesTogether: number; available: boolean }

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const timeField = "h-9 w-[92px] rounded-lg border-[1.5px] border-line-strong bg-white px-2 text-sm font-bold outline-none focus:border-ink disabled:opacity-40";
/** Today's date in India (YYYY-MM-DD). UTC would still say yesterday until 05:30 in the morning. */
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const isoDow = (d: string) => {
  const n = new Date(`${d}T12:00:00Z`).getUTCDay();
  return n === 0 ? 7 : n;
};

function LegChip({ leg, label }: { leg: LegState; label: string }) {
  const style =
    leg.state === "BOOKED" ? "bg-success-bg text-success" : leg.state === "REQUESTED" ? "bg-warning-bg text-warning" : leg.state === "WAITLISTED" ? "bg-[#DCE6FF] text-[#1E3A8A]" : "bg-surface-2 text-muted";
  const text =
    leg.state === "BOOKED" ? `Booked · ${leg.driverName} ${fmtTime(leg.departAt)}`
    : leg.state === "REQUESTED" ? `Asked ${leg.driverName} · ${fmtTime(leg.departAt)}`
    : leg.state === "WAITLISTED" ? "On waitlist"
    : "No ride yet";
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2.5 py-1 text-xs font-extrabold ${style}`}>
      <span className="text-[10px] uppercase opacity-70">{label}</span> {text}
    </span>
  );
}

/** Commute planner: plan the office week once; RYDO finds, requests or waitlists the rides. */
export default function MyWeekPage() {
  const { org, features } = useSession();
  const offices = useOffices();
  const [home, setHome] = useState<Place | null | undefined>(undefined);
  const [week, setWeek] = useState<CommuteDayView[] | null>(null);
  const [waits, setWaits] = useState<Wait[]>([]);
  const [favs, setFavs] = useState<Fav[]>([]);
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // Leave is the one thing marked on the calendar. Tap the first and the last day of your leave and those days are saved
  // as Leave at once (tap the same day twice for one day). Tapping a leave day makes it a ride day again.
  // Ride days themselves come from "My usual week".
  const [anchor, setAnchor] = useState<string | null>(null);
  // A leave range covers only your ride days from "My usual week" (Mon–Fri unless you changed them).
  const [onlyUsual, setOnlyUsual] = useState(true);
  // The calendar shows one month at a time; move between months and years.
  const [view, setView] = useState(() => ({ y: new Date().getFullYear(), m: new Date().getMonth() }));
  const [month, setMonth] = useState<CommuteDayView[] | null>(null);
  const loadMonth = useCallback(() => {
    const from = `${view.y}-${String(view.m + 1).padStart(2, "0")}-01`;
    const n = new Date(view.y, view.m + 1, 0).getDate();
    return api<CommuteDayView[]>("GET", `/me/commute?from=${from}&days=${n}`).then(setMonth, () => setMonth([]));
  }, [view]);
  const [usual, setUsual] = useState({ days: [1, 2, 3, 4, 5], toOffice: "08:30", toHome: "18:30" });

  const load = useCallback(() => {
    api<Place | null>("GET", "/me/home").then(setHome, () => setHome(null));
    api<CommuteDayView[]>("GET", "/me/commute?days=14").then(setWeek, () => setWeek([]));
    api<Wait[]>("GET", "/me/waitlist").then(setWaits, () => undefined);
    api<Fav[]>("GET", "/me/preferred-drivers").then(setFavs, () => undefined);
  }, []);
  useEffect(() => {
    if (org && features.share) load();
  }, [org, features.share, load]);
  // The month follows every change to the plan (and a new month).
  useEffect(() => {
    if (org && features.share) void loadMonth();
  }, [org, features.share, loadMonth, week]);

  async function act<T>(key: string, fn: () => Promise<T>, ok?: (r: T) => string) {
    setBusy(key);
    setMsg(undefined);
    try {
      const r = await fn();
      if (ok) setMsg({ tone: "ok", text: ok(r) });
      return r;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  if (!org) return null;
  if (!features.share) return <Notice tone="error">Carpool is not switched on for your company.</Notice>;

  const applyUsual = () =>
    act(
      "usual",
      () =>
        api<CommuteDayView[]>("PUT", "/me/commute", {
          days: (week ?? []).map((d) => (usual.days.includes(isoDow(d.date)) ? { date: d.date, status: "OFFICE", toOfficeTime: usual.toOffice, toHomeTime: usual.toHome, autoBook: true } : { date: d.date, status: "LEAVE", autoBook: true })),
        }),
      () => "Your next two weeks are set. Now tap “Find rides for my week”.",
    ).then((w) => w && setWeek(w));
  const plan = () =>
    act("plan", () => api<{ requested: number; booked: number; waitlisted: number; alreadySet: number }>("POST", "/me/commute/plan"), (r) => {
      const parts = [r.booked && `${r.booked} booked`, r.requested && `${r.requested} requested`, r.waitlisted && `${r.waitlisted} on the waitlist`].filter(Boolean);
      return parts.length ? `Done: ${parts.join(", ")}. Drivers answer in My trips; waitlisted legs get a seat as soon as one opens.` : "Nothing new to book: every ride day this week already has a ride or a waitlist place.";
    }).then(() => load());

  const officeDays = (week ?? []).filter((d) => d.status === "OFFICE").length;
  const todayIso = indiaToday();
  const pickedDay = month?.find((d) => d.date === (picked ?? todayIso)) ?? month?.find((d) => d.date >= todayIso) ?? month?.[0] ?? null;
  // Only this month and the next three: past months cannot be planned any more.
  const nowDate = new Date();
  const months = Array.from({ length: 4 }, (_, i) => {
    const d = new Date(nowDate.getFullYear(), nowDate.getMonth() + i, 1);
    return { y: d.getFullYear(), m: d.getMonth(), label: d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }) };
  });
  const lastDay = new Date(Date.UTC(months[3].y, months[3].m + 1, 0)).toISOString().slice(0, 10);

  const isLeave = (d: string) => {
    const s = month?.find((x) => x.date === d)?.status;
    return s === "LEAVE" || s === "WFH";
  };
  /** Saves several days (the API takes up to 31 per call, so a long leave goes in parts). */
  const putDays = async (days: object[]) => {
    let w: CommuteDayView[] = [];
    for (let i = 0; i < days.length; i += 31) w = await api<CommuteDayView[]>("PUT", "/me/commute", { days: days.slice(i, i + 31) });
    return w;
  };
  const markLeave = (dates: string[]) =>
    act("leave", () => putDays(dates.map((date) => ({ date, status: "LEAVE", autoBook: true }))), () => `Leave saved for ${summariseDays(dates)} (${dates.length} ${dates.length === 1 ? "day" : "days"}). No rides are looked for on these days.`).then((w) => w && setWeek(w));
  const backToRide = (d: string) =>
    act(`day${d}`, () => putDays([{ date: d, status: "OFFICE", toOfficeTime: usual.toOffice, toHomeTime: usual.toHome, autoBook: true }]), () => `${dayChip(d).top} ${dayChip(d).bottom} is a ride day again (${usual.toOffice} and ${usual.toHome}).`).then((w) => w && setWeek(w));

  /**
   * Tap on a day: start a leave, or finish it (saved at once). A day already on leave just opens, with a button to make it
   * a ride day again, so a stray tap never undoes a leave. Past days do nothing.
   */
  const pickDay = (d: string) => {
    if (d < todayIso || busy) return;
    setPicked(d);
    if (anchor) {
      const range = d === anchor ? [d] : datesBetween(anchor, d).filter((x) => x >= todayIso && x <= lastDay && (!onlyUsual || usual.days.includes(isoDow(x))));
      setAnchor(null);
      if (!range.length) return setMsg({ tone: "error", text: "None of those days is one of your ride days, so there was nothing to mark as leave." });
      void markLeave(range);
    } else if (isLeave(d)) {
      setMsg(undefined);
    } else {
      setMsg(undefined);
      setAnchor(d);
    }
  };
  const viewIdx = Math.max(0, months.findIndex((x) => x.y === view.y && x.m === view.m));
  const goMonth = (i: number) => {
    const t = months[Math.min(months.length - 1, Math.max(0, i))];
    setView({ y: t.y, m: t.m });
  };

  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]">
      <div className="flex min-w-0 flex-col gap-5">
        <PageHeader
          title="My week"
          sub="Tell RYDO the days you need a ride. It finds rides, asks drivers for you, and waitlists the rest."
          action={
            <Button variant="lime" className="h-12 px-5" loading={busy === "plan"} disabled={!home || officeDays === 0} onClick={plan}>
              <Icon name="sparkle" size={18} /> Find rides for my week
            </Button>
          }
        />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <Card title="Home" sub="Where drivers pick you up." icon="locate" tone="lime" className="flex flex-col gap-3">
          {home === undefined ? (
            <Skeleton className="h-12" />
          ) : (
            <PlaceField
              label="Where should drivers pick you up?"
              value={home}
              offices={offices}
              allowLocate
              onChange={(p) => {
                if (!p) return setHome(null);
                act("home", () => api<Place>("PUT", "/me/home", p), () => "Home saved.").then((h) => h && setHome(h));
              }}
            />
          )}
          {!home && home !== undefined && <p className="text-xs text-muted">Needed before RYDO can plan your week. Only drivers you ride with see your pickup point.</p>}
        </Card>

        <Card title="My usual week" sub="Your ride days and times, applied in one go. Other days are set to Leave." icon="calendar" tone="blue" className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Ride days">
            {DAYS.map((d, i) => {
              const on = usual.days.includes(i + 1);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => setUsual({ ...usual, days: on ? usual.days.filter((x) => x !== i + 1) : [...usual.days, i + 1] })} className={`h-10 w-12 rounded-xl text-sm font-extrabold transition-all ${on ? "bg-ink text-lime" : "bg-surface-2 text-muted"}`}>
                  {d}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            <label className="flex items-center gap-2">To office around <input type="time" value={usual.toOffice} onChange={(e) => setUsual({ ...usual, toOffice: e.target.value })} className={timeField} /></label>
            <label className="flex items-center gap-2">Back home around <input type="time" value={usual.toHome} onChange={(e) => setUsual({ ...usual, toHome: e.target.value })} className={timeField} /></label>
            <Button variant="ghost" loading={busy === "usual"} onClick={applyUsual}>Apply to the next 2 weeks</Button>
          </div>
        </Card>

        <Card title="Calendar" sub="Mark your leave: tap the first and the last day, and it is saved at once. Or open a day and use its Leave button." icon="calendar" tone="lime" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" aria-label="Previous month" disabled={viewIdx === 0} onClick={() => goMonth(viewIdx - 1)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"><Icon name="arrowLeft" size={16} /></button>
              <label className="sr-only" htmlFor="cal-m">Month</label>
              <select id="cal-m" value={viewIdx} onChange={(e) => goMonth(Number(e.target.value))} className="h-10 rounded-xl border-[1.5px] border-line-strong bg-white px-3 text-sm font-extrabold outline-none focus:border-ink">
                {months.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}
              </select>
              <button type="button" aria-label="Next month" disabled={viewIdx === months.length - 1} onClick={() => goMonth(viewIdx + 1)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"><Icon name="arrowRight" size={16} /></button>
              <button type="button" onClick={() => { goMonth(0); setPicked(null); }} className="h-10 rounded-xl px-3 text-sm font-extrabold underline">Today</button>
            </div>
            <span className="flex flex-wrap gap-3 text-xs font-bold text-muted">
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-ink" /> Ride</span>
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-orange" /> Leave</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-success" /> ride booked</span>
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full ring-2 ring-lime" /> first day of leave</span>
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-surface-2 ring-1 ring-line-strong" /> passed</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-2.5 text-sm">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-3 py-2 font-bold ring-1 ring-line" title="Set your ride days in My usual week">
              <input type="checkbox" className="h-4 w-4 accent-[#0B1426]" checked={onlyUsual} onChange={(e) => setOnlyUsual(e.target.checked)} />
              Only my ride days{usual.days.length ? ` (${[...usual.days].sort().map((d) => DAYS[d - 1]).join(" ")})` : ""}
            </label>
            <span className="min-w-0 flex-1 px-1 font-bold text-muted" aria-live="polite">
              {busy === "leave" ? "Saving your leave…" : anchor ? `Leave from ${dayChip(anchor).top} ${dayChip(anchor).bottom}: tap the last day (or the same day again for one day).` : "Tap the first day of your leave."}
            </span>
            {anchor && (
              <button type="button" onClick={() => setAnchor(null)} className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 font-extrabold text-danger ring-1 ring-line hover:bg-danger/5">
                <Icon name="x" size={14} /> Cancel
              </button>
            )}
          </div>
          {onlyUsual && usual.days.length === 0 && <p className="-mt-2 text-xs font-bold text-warning">No ride days are ticked in My usual week, so a range adds nothing. Tick your days there, or switch this off.</p>}
          {month === null ? <Skeleton className="mx-auto h-72 w-full max-w-md" /> : <div className={busy === "leave" ? "pointer-events-none opacity-60" : ""}><WeekCalendar week={month} selected={pickedDay?.date ?? null} chosen={anchor ? [anchor] : []} anchor={anchor} onPick={pickDay} /></div>}
          {pickedDay && pickedDay.date >= todayIso && (() => {
            // What the day holds, and the leave option when it is available: take leave, or end it.
            const d = pickedDay;
            const leave = d.status === "LEAVE" || d.status === "WFH";
            const starting = anchor === d.date;
            const c = dayChip(d.date);
            const dayName = `${c.top} ${c.bottom}`;
            return (
              <div className={`flex animate-rise flex-col gap-2 rounded-2xl bg-surface p-4 ${busy === `day${d.date}` || busy === "leave" ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-extrabold">{dayName}</p>
                  {leave && <Badge tone="warning">on leave</Badge>}
                </div>
                <p className="text-sm text-muted">
                  {leave ? "On leave: no rides are looked for on this day." : d.status === "OFFICE" ? `Ride day: to office around ${d.toOfficeTime ?? usual.toOffice}, back home around ${d.toHomeTime ?? usual.toHome}.` : "Not planned yet. “Apply to the next 2 weeks” in My usual week makes your ride days."}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {leave ? (
                    <Button variant="ghost" className="h-10" disabled={!!busy} onClick={() => void backToRide(d.date)}>
                      <Icon name="car" size={15} /> Make it a ride day
                    </Button>
                  ) : (
                    <Button
                      className="h-10"
                      disabled={!!busy}
                      onClick={() => {
                        setAnchor(null);
                        void markLeave([d.date]);
                      }}
                    >
                      <Icon name="calendar" size={15} /> {starting ? `Leave on ${dayName} only` : `Take leave on ${dayName}`}
                    </Button>
                  )}
                  {!leave && <span className="text-xs text-muted">{starting ? "or tap the last day of your leave in the calendar." : "For more days, tap the first and the last day in the calendar."}</span>}
                </div>
                {(d.status === "OFFICE" || d.toOffice.state !== "NONE" || d.toHome.state !== "NONE") && (
                  <span className="flex flex-wrap gap-1.5">
                    <LegChip leg={d.toOffice} label="to office" />
                    <LegChip leg={d.toHome} label="home" />
                  </span>
                )}
              </div>
            );
          })()}
        </Card>
      </div>

      <div className="flex flex-col gap-5 lg:sticky lg:top-[84px] lg:self-start">
        <Card title="My waitlist" icon="clock" tone="orange" className="flex flex-col gap-3">
          {waits.filter((w) => w.status !== "EXPIRED").length === 0 && <p className="text-sm text-muted">Nothing waiting. In Find a ride, tap “Join waitlist” when no seat fits.</p>}
          {waits
            .filter((w) => w.status !== "EXPIRED")
            .map((w) => (
              <div key={w.id} className="flex items-center gap-3 rounded-2xl bg-surface p-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-extrabold">{dayChip(w.criteria.date).top} {dayChip(w.criteria.date).bottom} · {w.criteria.fromTime}–{w.criteria.toTime}</span>
                  <span className="block truncate text-xs text-muted">{w.criteria.pickup.label} → {w.criteria.drop.label}</span>
                </span>
                <Badge tone={w.status === "MATCHED" ? "success" : w.status === "NOTIFIED" ? "lime" : "neutral"} dot={w.status === "WAITING"}>{w.status === "MATCHED" ? "seat asked" : w.status === "NOTIFIED" ? "seat open" : "waiting"}</Badge>
                {w.status === "WAITING" && (
                  <button type="button" aria-label="Leave waitlist" onClick={() => act(`w${w.id}`, () => api("DELETE", `/me/waitlist/${w.id}`)).then(load)} className="rounded-lg p-1 text-muted hover:bg-white hover:text-danger">
                    <Icon name="x" size={16} />
                  </button>
                )}
              </div>
            ))}
        </Card>

        <Card title="Preferred drivers" sub="Their rides show first." icon="star" tone="violet" className="flex flex-col gap-3">
          {favs.length === 0 && <EmptyState icon="users" title="None yet">Tap ♡ on a ride in Find a ride. Their rides then show first for you.</EmptyState>}
          {favs.map((f) => (
            <div key={f.membershipId} className="flex items-center gap-3 rounded-2xl bg-surface p-3 text-sm">
              <Avatar name={f.name} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block font-extrabold">{f.name}{f.rating ? <span className="text-muted"> · ★ {f.rating.toFixed(1)}</span> : null}</span>
                <span className="block text-xs text-muted">{f.ridesTogether} {f.ridesTogether === 1 ? "ride" : "rides"} together{f.available ? "" : " · not driving now"}</span>
              </span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => act(`f${f.membershipId}`, () => api<Fav[]>("DELETE", `/me/preferred-drivers/${f.membershipId}`)).then((r) => r && setFavs(r))} className="rounded-lg p-1 text-muted hover:bg-white hover:text-danger">
                <Icon name="x" size={16} />
              </button>
            </div>
          ))}
        </Card>
      </div>
    </section>
  );
}

/** Every date from a to b (either order), inclusive, as YYYY-MM-DD. */
function datesBetween(a: string, b: string) {
  const [from, to] = a <= b ? [a, b] : [b, a];
  const out: string[] = [];
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** "1–5 Dec, 8–10 Dec, 21 Dec": the chosen days as short runs (weekend gaps split a run). */
function summariseDays(days: string[]) {
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  const runs: [string, string][] = [];
  for (const d of [...days].sort()) {
    const last = runs[runs.length - 1];
    if (last && Date.parse(`${d}T12:00:00Z`) - Date.parse(`${last[1]}T12:00:00Z`) === 86_400_000) last[1] = d;
    else runs.push([d, d]);
  }
  return runs.map(([s, e]) => (s === e ? fmt(s) : `${fmt(s).split(" ")[0]}–${fmt(e)}`)).join(", ");
}

/** A month as a calendar: each day coloured by the plan, with dots for rides booked or asked for, and the chosen days ringed. */
function WeekCalendar({ week, selected, chosen, anchor, onPick }: { week: CommuteDayView[]; selected: string | null; chosen: string[]; anchor: string | null; onPick: (d: string) => void }) {
  const lead = week.length ? isoDow(week[0].date) - 1 : 0;
  const trail = week.length ? 7 - isoDow(week[week.length - 1].date) : 0;
  const today = indiaToday();
  // Days of the months before and after fill the first and last rows, greyed: they belong to another month.
  const shift = (d: string, by: number) => new Date(Date.parse(`${d}T12:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
  const before = week.length ? Array.from({ length: lead }, (_, i) => shift(week[0].date, i - lead)) : [];
  const after = week.length ? Array.from({ length: trail }, (_, i) => shift(week[week.length - 1].date, i + 1)) : [];
  const outside = (d: string) => (
    <span key={d} aria-hidden="true" title="Another month" className="flex aspect-square items-center justify-center rounded-xl bg-surface/60 text-sm font-bold text-muted/40">
      {Number(d.slice(8))}
    </span>
  );
  // Ride days dark, leave days orange (an old "Home" day shows as leave), unplanned days white.
  const tone = (st: string | null) => (st === "OFFICE" ? "bg-ink text-white" : st === "WFH" || st === "LEAVE" ? "bg-[#FFEDD5] text-[#9A3412]" : "bg-white text-ink ring-1 ring-line");
  const dot = (l: LegState) => (l.state === "BOOKED" ? "bg-success" : l.state === "REQUESTED" ? "bg-warning" : l.state === "WAITLISTED" ? "bg-[#2563EB]" : null);
  const current = selected ?? week[0]?.date;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-2">
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-extrabold uppercase tracking-wider text-muted">
        {DAYS.map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {before.map(outside)}
        {week.map((d, i) => {
          const n = Number(d.date.slice(8));
          const dots = [dot(d.toOffice), dot(d.toHome)].filter(Boolean);
          const isChosen = chosen.includes(d.date);
          const isAnchor = d.date === anchor;
          // A day that has passed keeps its place but turns grey and cannot be chosen.
          const past = d.date < today;
          // With days chosen, the rings show the choice; otherwise the one day being looked at.
          const on = !past && chosen.length === 0 && d.date === current;
          const ring = isAnchor ? "ring-[3px] ring-lime ring-offset-2 animate-pulse" : isChosen ? "ring-[3px] ring-sky ring-offset-2" : on ? "ring-[3px] ring-lime ring-offset-2" : "";
          return (
            <button
              key={d.date}
              type="button"
              disabled={past}
              onClick={() => onPick(d.date)}
              aria-pressed={isChosen || on}
              aria-label={`${d.date}: ${past ? "passed" : d.status === "OFFICE" ? "ride" : d.status ? "leave" : "not planned"}${isChosen ? ", chosen" : ""}${isAnchor ? ", range start" : ""}`}
              title={past ? "This day has passed" : undefined}
              style={{ animationDelay: `${i * 20}ms` }}
              className={`relative flex aspect-square animate-rise flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-extrabold transition-all ${past ? "cursor-not-allowed bg-surface-2 text-muted/60 line-through decoration-2" : `hover:-translate-y-0.5 hover:shadow-soft ${tone(d.status)}`} ${ring}`}
            >
              {d.date === today && <span title="Today" className="absolute right-1 top-1 h-2 w-2 rounded-full bg-lime ring-2 ring-white" />}
              <span className="text-base leading-none">{n}</span>
              <span className="flex h-2 gap-1">{dots.map((c, j) => <span key={j} className={`h-1.5 w-1.5 rounded-full ${c}`} />)}</span>
            </button>
          );
        })}
        {after.map(outside)}
      </div>
    </div>
  );
}

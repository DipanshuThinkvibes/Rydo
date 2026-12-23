"use client";

import { useCallback, useEffect, useState } from "react";
import { COMMUTE_DAYS_AHEAD, type CalendarRideView, type CalendarView, type CommuteDayView, type LegState, type Place } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { dayChip, fmtTime } from "@/lib/format";
import { Avatar, Badge, Button, Card, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PlaceField, useOffices } from "@/components/trip-bits";
import { busyText, ClashChoice, GoogleCalendarCard } from "@/components/google-calendar-card";

type Msg = { tone: "ok" | "error"; text: string } | undefined;
/** The rides a ride day needs: both ways, only home → office, or only office → home. */
type Legs = "both" | "to" | "back";
const LEG_CHOICES: { v: Legs; label: string }[] = [
  { v: "both", label: "Both ways" },
  { v: "to", label: "Only Home → Office" },
  { v: "back", label: "Only Office → Home" },
];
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
      {label && <span className="text-[10px] uppercase opacity-70">{label}</span>} {text}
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
  // Which rides a ride day needs: both ways (home → office in the morning, office → home in the evening) or one way only.
  const [usual, setUsual] = useState<{ days: number[]; toOffice: string; toHome: string; legs: Legs }>({ days: [1, 2, 3, 4, 5], toOffice: "08:30", toHome: "18:30", legs: "both" });
  /** The two leg times of a ride day from "My usual week": null = no ride needed that way. */
  const usualTimes = () => ({ toOfficeTime: usual.legs === "back" ? null : usual.toOffice, toHomeTime: usual.legs === "to" ? null : usual.toHome });
  // The dates "My usual week" is applied to: the next two weeks unless you pick a longer range (up to COMMUTE_DAYS_AHEAD days ahead).
  const [span, setSpan] = useState(() => ({ from: indiaToday(), to: addDays(indiaToday(), 13) }));

  // Google Calendar: booked rides in the person's own calendar, and clashes with their events to decide.
  const [cal, setCal] = useState<CalendarView | null | undefined>(undefined);
  const load = useCallback(() => {
    api<CalendarView>("GET", "/me/calendar").then(setCal, () => setCal(null));
    api<Place | null>("GET", "/me/home").then(setHome, () => setHome(null));
    api<CommuteDayView[]>("GET", "/me/commute?days=14").then(setWeek, () => setWeek([]));
    api<Wait[]>("GET", "/me/waitlist").then(setWaits, () => undefined);
    api<Fav[]>("GET", "/me/preferred-drivers").then(setFavs, () => undefined);
  }, []);
  useEffect(() => {
    if (org && features.share) load();
  }, [org, features.share, load]);
  // Back from connecting Google Calendar: say so once, then clean the address.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("calendar") !== "connected") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the address
    setMsg({ tone: "ok", text: "Google Calendar is connected. Your booked rides are in the “RYDO rides” calendar." });
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const resolveClash = (r: CalendarRideView, priority: "RIDE" | "EVENT") =>
    act(`cal${r.rideId}`, () => api<CalendarView>("POST", `/me/calendar/rides/${r.rideId}/resolve`, { priority }), () => (priority === "RIDE" ? "Your ride comes first: it is in your calendar. Move your own event if you need to." : "Your event comes first: the ride stays out of your calendar. Your seat is still booked.")).then((v) => v && setCal(v));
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

  const maxDay = addDays(indiaToday(), COMMUTE_DAYS_AHEAD - 1);
  const spanOk = span.from >= indiaToday() && span.to >= span.from && span.to <= maxDay;
  const applyUsual = () =>
    act(
      "usual",
      async () => {
        const days = datesBetween(span.from, span.to).map((date) => (usual.days.includes(isoDow(date)) ? { date, status: "OFFICE" as const, ...usualTimes(), autoBook: true } : { date, status: "LEAVE" as const, autoBook: true }));
        let w: CommuteDayView[] = [];
        // The API takes up to 31 days per call.
        for (let i = 0; i < days.length; i += 31) w = await api<CommuteDayView[]>("PUT", "/me/commute", { days: days.slice(i, i + 31) });
        return w;
      },
      () => `Your usual week is set from ${dayChip(span.from).bottom} to ${dayChip(span.to).bottom}. Now tap “Find rides for my week”.`,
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

  /** Saves several days (the API takes up to 31 per call, so a long leave goes in parts). */
  const putDays = async (days: object[]) => {
    let w: CommuteDayView[] = [];
    for (let i = 0; i < days.length; i += 31) w = await api<CommuteDayView[]>("PUT", "/me/commute", { days: days.slice(i, i + 31) });
    return w;
  };
  const markLeave = (dates: string[]) =>
    act("leave", () => putDays(dates.map((date) => ({ date, status: "LEAVE", autoBook: true }))), () => `Leave saved for ${summariseDays(dates)} (${dates.length} ${dates.length === 1 ? "day" : "days"}). No rides are looked for on these days.`).then((w) => w && setWeek(w));
  /**
   * Cancels leave on these days and puts them back the way the rest of your plan is: if you have ride days planned
   * (from "My usual week"), your usual ride days among them become ride days again; otherwise, and for any other day,
   * they are simply not planned. Rides are looked for again the next time RYDO plans your week.
   */
  const cancelLeave = (dates: string[], key: string) => {
    const planned = [...(week ?? []), ...(month ?? [])].some((x) => x.status === "OFFICE" && !dates.includes(x.date));
    const ride = planned ? dates.filter((x) => usual.days.includes(isoDow(x))) : [];
    const other = dates.filter((x) => !ride.includes(x));
    return act(
      key,
      async () => {
        let w: CommuteDayView[] | undefined;
        if (ride.length) w = await putDays(ride.map((date) => ({ date, status: "OFFICE", ...usualTimes(), autoBook: true })));
        if (other.length) w = await api<CommuteDayView[]>("POST", "/me/commute/clear", { dates: other });
        return w;
      },
      () => `Leave cancelled for ${summariseDays(dates)} (${dates.length} ${dates.length === 1 ? "day" : "days"}).${ride.length ? " Your usual ride days are ride days again." : " Those days are not planned now."}`,
    ).then((w) => w && setWeek(w));
  };
  /**
   * Changes the rides one day needs: switch a leg on or off, or move its time. At least one leg stays on
   * (no ride at all that day is Leave). Rides already booked are kept; the change counts for the next planning.
   */
  const saveLegs = (d: CommuteDayView, next: { toOfficeTime: string | null; toHomeTime: string | null }) => {
    if (!next.toOfficeTime && !next.toHomeTime) return setMsg({ tone: "error", text: "Keep at least one ride on. For no rides at all that day, take leave." });
    const c = dayChip(d.date);
    const what = next.toOfficeTime && next.toHomeTime ? `both ways (Home → Office ${next.toOfficeTime}, Office → Home ${next.toHomeTime})` : next.toOfficeTime ? `only Home → Office at ${next.toOfficeTime}` : `only Office → Home at ${next.toHomeTime}`;
    return act(`day${d.date}`, () => putDays([{ date: d.date, status: "OFFICE", ...next, autoBook: d.autoBook }]), () => `${c.top} ${c.bottom}: ${what}.`).then((w) => w && setWeek(w));
  };
  /** The whole leave a day belongs to: leave days next to each other (days off that are not ride days, like weekends, do not break it). */
  const leaveBlock = (d: string) => {
    if (!month) return [d];
    const i = month.findIndex((x) => x.date === d);
    const offOrLeave = (x: CommuteDayView) => x.status === "LEAVE" || x.status === "WFH" || (!x.status && !usual.days.includes(isoDow(x.date)));
    let a = i;
    let b = i;
    while (a > 0 && month[a - 1].date >= todayIso && offOrLeave(month[a - 1])) a--;
    while (b < month.length - 1 && offOrLeave(month[b + 1])) b++;
    return month.slice(a, b + 1).filter((x) => x.status === "LEAVE" || x.status === "WFH").map((x) => x.date);
  };

  /**
   * Tap on a day: it opens, to change its rides or take leave. While a leave is being picked ("Leave for several days"),
   * the tap is its last day instead and the leave is saved at once. A stray tap never changes anything. Past days do nothing.
   */
  const pickDay = (d: string) => {
    if (d < todayIso || busy) return;
    setPicked(d);
    setMsg(undefined);
    if (!anchor) return;
    const range = d === anchor ? [d] : datesBetween(anchor < d ? anchor : d, anchor < d ? d : anchor).filter((x) => x >= todayIso && x <= lastDay && (!onlyUsual || usual.days.includes(isoDow(x))));
    setAnchor(null);
    if (!range.length) return setMsg({ tone: "error", text: "None of those days is one of your ride days, so there was nothing to mark as leave." });
    void markLeave(range);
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
          title="My Week"
          sub="Tell RYDO the days you need a ride. It finds rides, asks drivers for you, and waitlists the rest."
          action={
            <Button variant="lime" className="h-12 px-5" loading={busy === "plan"} disabled={!home || officeDays === 0} onClick={plan}>
              <Icon name="sparkle" size={18} /> Find rides for my week
            </Button>
          }
        />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
        {/* Why "Find rides for my week" is greyed out. */}
        {home === null ? (
          <Notice tone="error">Set your home below first: RYDO needs to know where drivers pick you up before it can find rides for your week.</Notice>
        ) : home && week && officeDays === 0 ? (
          <p className="rounded-2xl bg-white p-3 text-sm text-muted shadow-soft">No ride days in the next 2 weeks yet. In “My usual week”, pick your days and tap “Apply to these dates”, then “Find rides for my week”.</p>
        ) : null}

        <Card title="1 · Your Home" sub="Where drivers pick you up in the morning and drop you in the evening." icon="locate" tone="lime" className="flex flex-col gap-3">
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
          {home && (
            // The two rides of a ride day, so it is clear what RYDO looks for.
            <div className="grid gap-2 sm:grid-cols-2">
              <span className="flex items-center gap-2 rounded-2xl bg-surface p-3 text-sm"><Icon name="building" size={16} className="shrink-0" /><span><span className="block font-extrabold">Morning: Home → Office</span><span className="text-muted">picked up near your home</span></span></span>
              <span className="flex items-center gap-2 rounded-2xl bg-surface p-3 text-sm"><Icon name="locate" size={16} className="shrink-0" /><span><span className="block font-extrabold">Evening: Office → Home</span><span className="text-muted">dropped near your home</span></span></span>
            </div>
          )}
        </Card>

        {/* Steps 2 and 3 need the home: until then they are shown but locked. */}
        <div className={`flex flex-col gap-5 ${home ? "" : "pointer-events-none select-none opacity-50"}`} aria-disabled={!home}>
        {!home && home !== undefined && <p className="-mb-2 text-sm font-bold text-muted">Set your home first to plan your week.</p>}
        <Card title="2 · My Usual Week" sub="Your ride days, which rides you need, and the times. Applied in one go; other days are set to Leave." icon="calendar" tone="blue" className="flex flex-col gap-3">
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
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Rides I need on a ride day">
            {LEG_CHOICES.map((c) => (
              <button key={c.v} type="button" role="radio" aria-checked={usual.legs === c.v} onClick={() => setUsual({ ...usual, legs: c.v })} className={`h-10 rounded-xl px-3 text-sm font-extrabold transition-all ${usual.legs === c.v ? "bg-ink text-lime" : "bg-surface-2 text-muted hover:text-ink"}`}>
                {c.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            {usual.legs !== "back" && <label className="flex items-center gap-2">Home → Office around <input type="time" value={usual.toOffice} onChange={(e) => setUsual({ ...usual, toOffice: e.target.value })} className={timeField} /></label>}
            {usual.legs !== "to" && <label className="flex items-center gap-2">Office → Home around <input type="time" value={usual.toHome} onChange={(e) => setUsual({ ...usual, toHome: e.target.value })} className={timeField} /></label>}
          </div>
          {usual.legs !== "both" && <p className="-mt-1 text-xs text-muted">{usual.legs === "to" ? "RYDO finds only your morning ride; you get home your own way." : "RYDO finds only your evening ride; you get to the office your own way."} You can still change a single day in the calendar.</p>}
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            <label className="flex items-center gap-2">From <input type="date" value={span.from} min={todayIso} max={maxDay} onChange={(e) => setSpan({ ...span, from: e.target.value })} className={`${timeField} w-[150px]`} /></label>
            <label className="flex items-center gap-2">Until <input type="date" value={span.to} min={span.from} max={maxDay} onChange={(e) => setSpan({ ...span, to: e.target.value })} className={`${timeField} w-[150px]`} /></label>
            <Button variant="ghost" loading={busy === "usual"} disabled={!spanOk} onClick={applyUsual}>Apply to these dates</Button>
          </div>
          {!spanOk && <p className="text-xs font-bold text-danger">Pick dates from today up to {COMMUTE_DAYS_AHEAD} days ahead, with Until on or after From.</p>}
        </Card>

        <Card title="3 · Calendar" sub="Open a day to change its rides. Mark leave: tap the first and the last day, and it is saved at once." icon="calendar" tone="lime" className="flex flex-col gap-4">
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
              {busy === "leave" ? "Saving your leave…" : anchor ? `Leave from ${dayChip(anchor).top} ${dayChip(anchor).bottom}: tap the last day (or the same day again for one day).` : "Tap a day to change its rides or take leave."}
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
                  {leave ? (() => { const block = leaveBlock(d.date); return block.length > 1 ? `On leave (${summariseDays(block)}, ${block.length} days): no rides are looked for. Cut it short or cancel it below.` : "On leave: no rides are looked for on this day."; })() : d.status === "OFFICE" ? (d.toOfficeTime && d.toHomeTime ? "Ride day, both ways. Switch a ride off or change its time below." : d.toOfficeTime ? "Ride day: only Home → Office. Switch on Office → Home if you need it." : "Ride day: only Office → Home. Switch on Home → Office if you need it.") : usual.days.includes(isoDow(d.date)) ? "Not planned yet. “Apply to these dates” in My usual week makes your ride days." : "Not one of your ride days."}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {leave ? (
                    (() => {
                      const block = leaveBlock(d.date);
                      const rest = block.filter((x) => x >= d.date);
                      return (
                        <>
                          <Button variant="ghost" className="h-10" disabled={!!busy} onClick={() => void cancelLeave([d.date], `day${d.date}`)}>
                            <Icon name="x" size={15} /> Cancel leave on {dayName}
                          </Button>
                          {block.length > 1 && rest.length > 1 && rest.length < block.length && (
                            <Button variant="ghost" className="h-10" disabled={!!busy} onClick={() => void cancelLeave(rest, "leave")}>
                              <Icon name="car" size={15} /> Back from {dayName} ({rest.length} days less)
                            </Button>
                          )}
                          {block.length > 1 && (
                            <Button variant="ghost" className="h-10" disabled={!!busy} onClick={() => { if (confirm(`Cancel your whole leave, ${summariseDays(block)}?`)) void cancelLeave(block, "leave"); }}>
                              <Icon name="calendar" size={15} /> Cancel the whole leave ({block.length} days)
                            </Button>
                          )}
                        </>
                      );
                    })()
                  ) : !d.status && !usual.days.includes(isoDow(d.date)) && !starting ? null : (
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
                  {!leave && !starting && (d.status || usual.days.includes(isoDow(d.date))) && (
                    <Button variant="ghost" className="h-10" disabled={!!busy} onClick={() => { setMsg(undefined); setAnchor(d.date); }}>
                      Leave for several days
                    </Button>
                  )}
                  {starting && <span className="text-xs text-muted">or tap the last day of your leave in the calendar.</span>}
                </div>
                {d.status === "OFFICE" ? (
                  // The two rides of this day, each on or off with its own time, and where it stands.
                  <div className="flex flex-col gap-2">
                    {([
                      { key: "toOfficeTime", label: "Home → Office", icon: "building", time: d.toOfficeTime, fallback: usual.toOffice, leg: d.toOffice },
                      { key: "toHomeTime", label: "Office → Home", icon: "locate", time: d.toHomeTime, fallback: usual.toHome, leg: d.toHome },
                    ] as const).map((x) => {
                      const on = !!x.time;
                      const current = { toOfficeTime: d.toOfficeTime, toHomeTime: d.toHomeTime };
                      return (
                        <div key={x.key} className={`flex flex-wrap items-center gap-2 rounded-xl bg-white p-2.5 ring-1 ring-line ${on ? "" : "opacity-70"}`}>
                          <label className="relative inline-flex cursor-pointer items-center">
                            <input type="checkbox" role="switch" aria-label={`Need a ride ${x.label} on ${dayName}`} className="peer sr-only" checked={on} disabled={!!busy} onChange={(e) => void saveLegs(d, { ...current, [x.key]: e.target.checked ? x.fallback : null })} />
                            <span className="relative h-6 w-10 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-ink peer-checked:after:translate-x-4 peer-checked:after:bg-lime peer-focus-visible:ring-2 peer-focus-visible:ring-lime" />
                          </label>
                          <Icon name={x.icon} size={15} className="shrink-0 text-muted" />
                          <span className="text-sm font-extrabold">{x.label}</span>
                          {on ? (
                            <input
                              key={`${d.date}${x.key}${x.time}`}
                              type="time"
                              aria-label={`${x.label} time on ${dayName}`}
                              defaultValue={x.time ?? ""}
                              disabled={!!busy}
                              onBlur={(e) => { if (e.target.value && e.target.value !== x.time) void saveLegs(d, { ...current, [x.key]: e.target.value }); }}
                              className={timeField}
                            />
                          ) : (
                            <span className="text-xs text-muted">not needed</span>
                          )}
                          {on && <span className="ml-auto"><LegChip leg={x.leg} label="" /></span>}
                        </div>
                      );
                    })}
                  </div>
                ) : (d.toOffice.state !== "NONE" || d.toHome.state !== "NONE") ? (
                  <span className="flex flex-wrap gap-1.5">
                    <LegChip leg={d.toOffice} label="Home → Office" />
                    <LegChip leg={d.toHome} label="Office → Home" />
                  </span>
                ) : null}
                {cal?.connected && (() => {
                  // A booked leg of this day that clashes with the person's own Google Calendar.
                  const ids = [d.toOffice, d.toHome].flatMap((l) => (l.state === "BOOKED" || l.state === "REQUESTED" ? [l.rideId] : []));
                  return cal.rides
                    .filter((r) => ids.includes(r.rideId) && (r.state === "CLASH" || r.decision))
                    .map((r) => (
                      <div key={r.rideId} className={`flex flex-col gap-2 rounded-xl p-3 text-sm ${r.state === "CLASH" ? "bg-[#FFEDD5]" : "bg-white"}`}>
                        <span className="flex items-center gap-2 font-extrabold"><Icon name="calendar" size={14} /> {r.state === "CLASH" ? "Clashes with your Google Calendar" : r.decision === "RIDE_FIRST" ? "Your ride comes first" : "Your event comes first"} · {fmtTime(r.departAt)}</span>
                        <span className="text-muted">{busyText(r)}</span>
                        <ClashChoice ride={r} busy={!!busy} onResolve={resolveClash} />
                      </div>
                    ));
                })()}
              </div>
            );
          })()}
        </Card>
        </div>
      </div>

      <div className="flex flex-col gap-5 lg:sticky lg:top-[84px] lg:self-start">
        <GoogleCalendarCard cal={cal} busy={busy} onResolve={resolveClash} />

        <Card title="My Waitlist" icon="clock" tone="orange" className="flex flex-col gap-3">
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

        <Card title="Preferred Drivers" sub="Their rides show first." icon="star" tone="violet" className="flex flex-col gap-3">
          {favs.length === 0 && <EmptyState icon="users" title="None Yet">Tap ♡ on a ride in Find a ride. Their rides then show first for you.</EmptyState>}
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

/** The date n days after d (YYYY-MM-DD). */
function addDays(d: string, n: number) {
  return new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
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

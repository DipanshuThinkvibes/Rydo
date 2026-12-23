"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CalendarView, LatLng } from "@rydo/shared";
import { api, apiWithMeta, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtIn, fmtTime, fmtWhen } from "@/lib/format";
import { toPath, useNow } from "@/lib/use-now";
import { Avatar, Badge, Button, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Pin, Plate } from "@/components/trip-bits";
import { MapView, type MapMarker, type MapRoute } from "@/components/map/map-view";
import { MismatchDialog } from "@/components/mismatch-dialog";
import { RiderLive, Stars, useLiveRide } from "@/components/trip-live";
import { RegularRidesList, RideAlertsList } from "@/components/standing-rides";

interface Booking {
  id: string;
  status: string;
  seats: number;
  pickupLabel: string;
  dropLabel: string;
  pickup: LatLng | null;
  drop: LatLng | null;
  route: string | null;
  pin: string | null;
  lateCancel: boolean;
  costShareEstimate: number | null;
  ride: { id: string; departAt: string; status: string; from: string; to: string; driverName: string; driverMembershipId: string; ratedDriver: boolean; driverPhotoUrl?: string | null; vehicle: { make: string; model: string; color: string; plateNumber: string; verified?: boolean; photoUrl?: string | null } };
}
interface Req {
  id: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "EXPIRED" | "CANCELLED";
  seats: number;
  pickupLabel: string;
  matchScore: number | null;
  createdAt: string;
  expiresAt: string;
  ride: { id: string; departAt: string; from: string; to: string; driverName: string; driverPhotoUrl?: string | null; plateNumber: string; vehicleVerified?: boolean };
}

interface DrivingRide {
  id: string;
  direction: string;
  originLabel: string;
  destinationLabel: string;
  departAt: string;
  seatsTotal: number;
  seatsBooked: number;
  status: string;
  pendingRequests: number;
  route: string | null;
  durationSeconds?: number | null;
}

type Mode = "ride" | "drive";
type Section = "upcoming" | "waitlist" | "history";

/** A rider's past trip from GET /me/bookings/history (pickup and drop kept for "Book again"). */
interface HistoryBooking {
  id: string;
  status: string;
  seats: number;
  pickupLabel: string;
  dropLabel: string;
  pickup: LatLng | null;
  drop: LatLng | null;
  costShareEstimate: number | null;
  ride: { id: string; departAt: string; status: string; from: string; to: string; driverName: string; driverMembershipId: string; ratedDriver: boolean; distanceMeters: number | null; vehicle: { make: string; model: string; color: string; plateNumber: string } };
}
/** A ride I drove (or that had riders) from GET /rides/driving/history. */
interface DrivenRide {
  id: string;
  originLabel: string;
  destinationLabel: string;
  departAt: string;
  status: string;
  seatsTotal: number;
  distanceMeters: number | null;
  cancelReason: string | null;
  ridersCarried: number;
}

/** How many times, from the first history page: my trips by how they ended, and completed rides per driver. */
type RiderMeta = { nextBefore: string | null; totals: { completed: number; cancelled: number; noShow: number } | null; completedWithDriver: Record<string, number> };
type DriverMeta = { nextBefore: string | null; totals: { completed: number; ridersCarried: number } | null };
const times = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Book again": Find a ride with the same pickup, drop and time of day, searched straight away. */
function bookAgainHref(b: { pickupLabel: string; dropLabel: string; pickup: LatLng | null; drop: LatLng | null; ride: { departAt: string } }) {
  if (!b.pickup || !b.drop) return null;
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date(b.ride.departAt));
  const q = new URLSearchParams({ pLat: String(b.pickup.lat), pLng: String(b.pickup.lng), pLabel: b.pickupLabel, dLat: String(b.drop.lat), dLng: String(b.drop.lng), dLabel: b.dropLabel, time });
  return `/ride?${q}`;
}
const historyLabel = (s: string) => ({ COMPLETED: "completed", NO_SHOW: "no-show", CANCELLED_BY_RIDER: "you cancelled", CANCELLED_BY_DRIVER: "driver cancelled", CONFIRMED: "over", BOARDED: "over" })[s] ?? s.toLowerCase().replace(/_/g, " ");

/** Upcoming | Waitlist | History, as on the app's My rides tab. */
function SectionTabs({ value, onChange, counts }: { value: Section; onChange: (s: Section) => void; counts: { upcoming: number; waitlist: number } }) {
  const tabs: { v: Section; label: string; n?: number }[] = [
    { v: "upcoming", label: "Upcoming", n: counts.upcoming },
    { v: "waitlist", label: "Waitlist", n: counts.waitlist },
    { v: "history", label: "History" },
  ];
  return (
    <div role="tablist" aria-label="My trips" className="grid grid-cols-3 rounded-2xl bg-surface-2 p-1">
      {tabs.map((t) => (
        <button
          key={t.v}
          type="button"
          role="tab"
          aria-selected={value === t.v}
          onClick={() => onChange(t.v)}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-extrabold transition-colors ${value === t.v ? "bg-white text-ink shadow-soft" : "text-muted hover:text-ink"}`}
        >
          {t.label}
          {t.n !== undefined && t.n > 0 && <span className={`rounded-full px-1.5 text-[11px] ${value === t.v ? "bg-ink text-lime" : "bg-line text-ink"}`}>{t.n}</span>}
        </button>
      ))}
    </div>
  );
}

/** A ride as an event, for Google Calendar's own "new event" page. Never the PIN. */
interface QuickEvent {
  title: string;
  start: string;
  durationSeconds?: number | null;
  location: string;
  details: string;
}

/** Google Calendar's page for a new event, filled in. Works without connecting: the person checks it and presses Save. */
function googleEventUrl(e: QuickEvent) {
  const start = new Date(e.start);
  const end = new Date(start.getTime() + (e.durationSeconds ? e.durationSeconds * 1000 : 45 * 60_000));
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${stamp(start)}/${stamp(end)}`, location: e.location, details: e.details });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** A trip still on the road is never over; one that is finished or cancelled always is. */
const OVER_GRACE_MS = 30 * 60_000;
const DEFAULT_TRIP_MS = 45 * 60_000;
/**
 * Over by the clock: its expected end (departure + drive time, or 45 minutes when unknown) passed more than 30 minutes ago
 * and the driver is not driving it right now. My trips moves it out of Booked/Driving into Recent with an "over" badge.
 */
function tripIsOver(departAt: string, rideStatus: string, now: number, durationSeconds?: number | null) {
  if (rideStatus === "IN_PROGRESS") return false;
  if (rideStatus === "COMPLETED" || rideStatus === "CANCELLED") return true;
  return new Date(departAt).getTime() + (durationSeconds ? durationSeconds * 1000 : DEFAULT_TRIP_MS) + OVER_GRACE_MS < now;
}

/** This site's address, for links inside calendar events (empty while rendering on the server). */
const webOrigin = () => (typeof window === "undefined" ? "" : window.location.origin);

const reqLabel = { PENDING: "waiting for driver", ACCEPTED: "accepted", DECLINED: "declined", EXPIRED: "no answer", CANCELLED: "cancelled" };
const rideStatusLabel: Record<string, string> = { SCHEDULED: "scheduled", FULL: "full", IN_PROGRESS: "on the road", COMPLETED: "completed" };

/**
 * The ride's place in the person's Google Calendar. Connected: a switch, or a nudge to choose when it clashes.
 * Not connected: "Add to Google Calendar" opens Google with the ride filled in (no sync: a later change is not followed).
 */
function CalendarChip({ cal, rideId, busy, onToggle, quick }: { cal: CalendarView | null; rideId: string; busy: boolean; onToggle: (rideId: string, included: boolean) => void; quick: QuickEvent }) {
  const base = "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-extrabold transition-colors";
  const r = cal?.connected ? cal.rides.find((x) => x.rideId === rideId) : undefined;
  if (!r) {
    return (
      <a
        href={googleEventUrl(quick)}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
        title="Opens Google Calendar with this ride filled in. Press Save there."
        className={`${base} bg-surface-2 text-ink hover:bg-line`}
      >
        <Icon name="calendar" size={13} /> Add to Google Calendar
      </a>
    );
  }
  if (r.state === "CLASH") {
    return (
      <Link href="/settings/calendar" onClick={(e) => e.stopPropagation()} className={`${base} bg-[#FFEDD5] text-[#9A3412] hover:bg-[#FED7AA]`}>
        <Icon name="alert" size={13} /> Calendar clash: choose
      </Link>
    );
  }
  const on = r.included && r.state !== "EVENT_FIRST";
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={busy}
      title={on ? "Take this ride out of your Google Calendar" : "Put this ride in your Google Calendar"}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(rideId, !on);
      }}
      className={`${base} disabled:opacity-60 ${on ? "bg-ink text-lime hover:bg-ink/90" : "bg-surface-2 text-muted hover:text-ink"}`}
    >
      <Icon name={on ? "check" : "calendar"} size={13} /> {on ? "In calendar" : "Add to calendar"}
    </button>
  );
}

/** What a rider sees when opening a past trip in Recent: when, where, who drove, which car, and how it ended. No PIN. */
function PastTripDetails({ b, label, withDriver }: { b: Pick<Booking, "id" | "status" | "seats" | "pickupLabel" | "dropLabel" | "costShareEstimate"> & { lateCancel?: boolean; ride: Pick<Booking["ride"], "id" | "departAt" | "from" | "to" | "driverName" | "vehicle"> & { driverPhotoUrl?: string | null } }; label: string; withDriver?: number }) {
  const rows: { icon: "clock" | "route" | "locate" | "flag" | "users" | "ticket"; k: string; v: React.ReactNode }[] = [
    { icon: "clock", k: "When", v: fmtWhen(b.ride.departAt) },
    { icon: "route", k: "Ride", v: `${b.ride.from} → ${b.ride.to}` },
    { icon: "locate", k: "Pickup", v: b.pickupLabel },
    { icon: "flag", k: "Drop", v: b.dropLabel },
    { icon: "users", k: "Seats", v: `${b.seats} ${b.seats === 1 ? "seat" : "seats"}${b.costShareEstimate ? ` · est. share ₹${Math.round(b.costShareEstimate)}` : ""}` },
    { icon: "ticket", k: "Status", v: `${label}${b.lateCancel ? " (cancelled late)" : ""}` },
  ];
  return (
    <div id={`trip-${b.id}`} className="flex animate-rise flex-col gap-3 rounded-2xl bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={b.ride.driverName} size={44} photoUrl={b.ride.driverPhotoUrl} />
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">{b.ride.driverName}</span>
          <span className="flex flex-wrap items-center gap-1.5 text-muted">{b.ride.vehicle.color} {b.ride.vehicle.make} {b.ride.vehicle.model} <Plate plate={b.ride.vehicle.plateNumber} /></span>
        </span>
        {!!withDriver && <Badge tone="lime">{times(withDriver, "ride", "rides")} completed together</Badge>}
        {b.ride.vehicle.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={b.ride.vehicle.photoUrl} alt={`${b.ride.vehicle.make} ${b.ride.vehicle.model}`} className="h-12 w-20 shrink-0 rounded-xl object-cover" />
        )}
      </div>
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.k} className="flex items-start gap-2">
            <Icon name={r.icon} size={15} className="mt-0.5 shrink-0 text-muted" />
            <span className="min-w-0">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">{r.k}</dt>
              <dd className="font-bold">{r.v}</dd>
            </span>
          </div>
        ))}
      </dl>
      {/* The ride chat stays open after the trip, but not for a cancelled seat. */}
      {["CONFIRMED", "BOARDED", "NO_SHOW", "COMPLETED"].includes(b.status) && <Link href={`/messages/${b.ride.id}`} className="w-fit text-sm font-extrabold underline">Messages with the driver</Link>}
    </div>
  );
}

/** "12 rides completed · 1 cancelled": how many times, above a history list. Zero counts other than the first are left out. */
function TimesLine({ items }: { items: { n: number; label: string; strong?: boolean }[] }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      {items.filter((x, i) => i === 0 || x.n > 0).map((x) => (
        <span key={x.label} className={x.strong ? "inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 font-extrabold text-ink" : "rounded-full bg-surface-2 px-3 py-1 font-bold text-muted"}>
          {x.strong && <Icon name="check" size={14} />}{x.label}
        </span>
      ))}
    </p>
  );
}

/** Ride / Drive switch: show the trips you take as a rider, or the rides you give as a driver. */
function ModeToggle({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) {
  const options: { value: Mode; label: string; icon: "car" | "wheel" }[] = [
    { value: "ride", label: "Ride", icon: "car" },
    { value: "drive", label: "Drive", icon: "wheel" },
  ];
  return (
    // Two equal halves that size to their text, so the switch always fits inside the header and never shifts it.
    <div role="radiogroup" aria-label="Show trips as" className="grid grid-cols-2 rounded-2xl bg-surface-2 p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`flex h-9 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime ${on ? "bg-ink text-lime shadow-soft" : "text-muted hover:text-ink"}`}
          >
            <Icon name={o.icon} size={16} /> {o.label}
          </button>
        );
      })}
    </div>
  );
}

export default function TripsPage() {
  const { org } = useSession();
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [requests, setRequests] = useState<Req[]>([]);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [reporting, setReporting] = useState<{ id: string; name: string } | null>(null);
  const [mode, setMode] = useState<Mode>("ride");
  const [driving, setDriving] = useState<DrivingRide[] | null>(null);
  const [pickedDrive, setPickedDrive] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("upcoming");
  const [history, setHistory] = useState<HistoryBooking[] | null>(null);
  const [historyNext, setHistoryNext] = useState<string | null>(null);
  const [riderCount, setRiderCount] = useState<{ totals: RiderMeta["totals"]; withDriver: Record<string, number> }>({ totals: null, withDriver: {} });
  const [driverTotals, setDriverTotals] = useState<DriverMeta["totals"]>(null);
  const countRider = (m: RiderMeta) => setRiderCount((c) => ({ totals: m.totals ?? c.totals, withDriver: { ...c.withDriver, ...m.completedWithDriver } }));
  const [drove, setDrove] = useState<DrivenRide[] | null>(null);
  const [droveNext, setDroveNext] = useState<string | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const now = useNow(1000);

  // ?section=upcoming|waitlist|history opens one section (links from Home and notifications).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("section");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the address
    if (q === "waitlist" || q === "history") setSection(q);
  }, []);
  const page = (path: string, before?: string) => `${path}${before ? `?before=${encodeURIComponent(before)}` : ""}`;
  const loadHistory = useCallback(
    (before?: string) =>
      apiWithMeta<HistoryBooking[], RiderMeta>("GET", page("/me/bookings/history", before)).then((r) => {
        setHistory((h) => (before && h ? [...h, ...r.data] : r.data));
        setHistoryNext(r.meta.nextBefore);
        countRider(r.meta);
      }),
    [],
  );
  const loadDrove = useCallback(
    (before?: string) =>
      apiWithMeta<DrivenRide[], DriverMeta>("GET", page("/rides/driving/history", before)).then((r) => {
        setDrove((h) => (before && h ? [...h, ...r.data] : r.data));
        setDroveNext(r.meta.nextBefore);
        if (r.meta.totals) setDriverTotals(r.meta.totals);
      }),
    [],
  );
  // History loads only when it is opened.
  const wantHistory = !!org && mode === "ride" && section === "history" && history === null;
  useEffect(() => {
    if (!wantHistory) return;
    apiWithMeta<HistoryBooking[], RiderMeta>("GET", "/me/bookings/history").then(
      (r) => {
        setHistory(r.data);
        setHistoryNext(r.meta.nextBefore);
        countRider(r.meta);
      },
      () => setMsg({ tone: "error", text: "Could not load your ride history." }),
    );
  }, [wantHistory]);
  const wantDrove = !!org && mode === "drive" && drove === null;
  useEffect(() => {
    if (!wantDrove) return;
    apiWithMeta<DrivenRide[], DriverMeta>("GET", "/rides/driving/history").then(
      (r) => {
        setDrove(r.data);
        setDroveNext(r.meta.nextBefore);
        setDriverTotals(r.meta.totals);
      },
      () => setDrove([]),
    );
  }, [wantDrove]);
  async function more(fn: () => Promise<void>) {
    setMoreBusy(true);
    await fn().catch(() => setMsg({ tone: "error", text: "Could not load more." }));
    setMoreBusy(false);
  }

  const fetchAll = useCallback(() => Promise.all([api<Booking[]>("GET", "/me/bookings"), api<Req[]>("GET", "/me/requests")]), []);
  const show = useCallback(([b, r]: [Booking[], Req[]]) => {
    setBookings(b);
    setRequests(r);
  }, []);
  useEffect(() => {
    if (!org || mode !== "ride") return;
    fetchAll().then(show, () => setMsg({ tone: "error", text: "Could not load your trips." }));
    const t = setInterval(() => fetchAll().then(show, () => undefined), 20_000);
    return () => clearInterval(t);
  }, [org, mode, fetchAll, show]);
  // Rides you drive load only when the Drive side is open, so riders make no extra request.
  useEffect(() => {
    if (!org || mode !== "drive") return;
    const load = () => api<DrivingRide[]>("GET", "/rides/driving").then(setDriving, () => setMsg({ tone: "error", text: "Could not load the rides you drive." }));
    load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [org, mode]);

  // Google Calendar: one request when the page opens (and on Ride/Drive switch) for the per-ride "In calendar" switch.
  const [cal, setCal] = useState<CalendarView | null>(null);
  const [calBusy, setCalBusy] = useState<string | null>(null);
  useEffect(() => {
    if (org) api<CalendarView>("GET", "/me/calendar").then(setCal, () => setCal(null));
  }, [org, mode]);
  async function toggleCalendar(rideId: string, included: boolean) {
    setCalBusy(rideId);
    try {
      setCal(await api<CalendarView>("PUT", `/me/calendar/rides/${rideId}`, { included }));
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "Your calendar could not be updated." });
    } finally {
      setCalBusy(null);
    }
  }
  const calChip = (rideId: string, quick: QuickEvent) => <CalendarChip cal={cal} rideId={rideId} busy={calBusy === rideId} onToggle={toggleCalendar} quick={quick} />;

  function switchMode(m: Mode) {
    setMode(m);
    setMsg(undefined);
  }

  async function act(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    setMsg(undefined);
    try {
      const res = (await fn()) as { late?: boolean } | undefined;
      show(await fetchAll());
      setMsg({ tone: "ok", text: res?.late ? `${ok} It was inside the free-cancel window, so your reliability score went down.` : ok });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  }

  // Re-checked every minute (not every second), so a trip moves to Recent once its time has passed.
  const minute = Math.floor(now / 60_000);
  const live = useMemo(() => (bookings ?? []).filter((b) => (b.status === "CONFIRMED" || b.status === "BOARDED") && !tripIsOver(b.ride.departAt, b.ride.status, minute * 60_000)), [bookings, minute]);
  const past = (bookings ?? []).filter((b) => !live.includes(b));
  /** Badge for a trip in Recent: finished, cancelled, no-show, or simply over by the clock. */
  const pastLabel = (b: Booking) => (b.status === "CONFIRMED" || b.status === "BOARDED" ? (b.ride.status === "CANCELLED" ? "cancelled" : "over") : b.status.toLowerCase().replace(/_/g, " "));
  const [rating, setRating] = useState<string | null>(null);
  // A past trip opened with its arrow in Recent: its details show under the row and its route on the map.
  const [openPast, setOpenPast] = useState<string | null>(null);
  const openedRecent = mode === "ride" && section === "upcoming" ? past.find((b) => b.id === openPast) : undefined;
  const openedHistory = mode === "ride" && section === "history" ? history?.find((b) => b.id === openPast) : undefined;
  const opened = openedRecent ?? (openedHistory ? { ...openedHistory, route: null as string | null } : undefined);
  const pending = requests.filter((r) => r.status === "PENDING");
  const recent = requests.filter((r) => r.status !== "PENDING" && r.status !== "ACCEPTED").slice(0, 6);
  const selected = mode === "ride" && section === "upcoming" ? live.find((b) => b.id === picked) ?? live[0] : undefined;
  const liveState = useLiveRide(selected?.ride.id ?? null);

  const driveUpcoming = (driving ?? []).filter((r) => !tripIsOver(r.departAt, r.status, minute * 60_000, r.durationSeconds));
  const driveDone = (driving ?? []).filter((r) => !driveUpcoming.includes(r));
  const selectedDrive = mode === "drive" ? driveUpcoming.find((r) => r.id === pickedDrive) ?? driveUpcoming[0] : undefined;

  // The map shows the opened past trip first, else the selected booked ride, else the selected ride you drive.
  const onMap = opened ?? selected;
  const routes: MapRoute[] = onMap
    ? [{ id: onMap.id, path: toPath(onMap.route), active: true }]
    : selectedDrive
      ? [{ id: selectedDrive.id, path: toPath(selectedDrive.route), active: true }]
      : [];
  const markers: MapMarker[] = [];
  if (onMap?.pickup) markers.push({ id: "pickup", at: onMap.pickup, kind: "pickup", label: opened ? "Pickup" : "Meet here", title: onMap.pickupLabel });
  if (onMap?.drop) markers.push({ id: "drop", at: onMap.drop, kind: "drop", label: "Drop", title: onMap.dropLabel });

  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)] xl:grid-cols-[minmax(0,1fr)_480px]">
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader
          title="My Trips"
          sub="Rides you booked with their PIN, requests waiting for a driver, and your history. Switch with Ride or Drive."
          action={<ModeToggle value={mode} onChange={switchMode} />}
        />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
        {cal?.available && !cal.connected && (
          <Link href="/settings/calendar" className="flex items-center gap-3 rounded-[20px] bg-white p-3.5 text-sm shadow-soft transition-shadow hover:shadow-lift">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-lime text-ink"><Icon name="calendar" size={17} /></span>
            <span className="min-w-0 flex-1"><span className="font-extrabold">{cal.needsReconnect ? "Connect Google Calendar again" : "Get ride reminders in Google Calendar"}</span><span className="block text-muted">Your rides in a calendar of their own, with a reminder before each.</span></span>
            <Icon name="arrowRight" size={16} className="text-muted" />
          </Link>
        )}

        {mode === "drive" ? (
          driving === null ? (
            <div className="flex flex-col gap-3" aria-label="Loading">
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3">
                <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-lime text-ink"><Icon name="wheel" size={16} /></span> Driving <Badge tone="neutral">{driveUpcoming.length}</Badge></h2>
                {driveUpcoming.length === 0 && (
                  <EmptyState icon="route" title="No Rides to Drive">
                    <Link href="/drive" className="font-extrabold text-ink underline">Offer a ride</Link> and it will show up here.
                  </EmptyState>
                )}
                {driveUpcoming.map((r, i) => {
                  const active = r.id === selectedDrive?.id;
                  const until = new Date(r.departAt).getTime() - now;
                  return (
                    <article
                      key={r.id}
                      onClick={() => setPickedDrive(r.id)}
                      style={{ animationDelay: `${i * 60}ms` }}
                      className={`flex animate-rise cursor-pointer flex-col gap-3 rounded-[22px] border-2 bg-white p-5 shadow-soft transition-all hover:shadow-lift ${active ? "border-ink" : "border-transparent"}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xl font-extrabold">{fmtWhen(r.departAt)}</p>
                          <p className="text-sm text-muted">{r.originLabel} → {r.destinationLabel}</p>
                        </div>
                        <span className="flex flex-col items-end gap-1.5">
                          <Badge tone={r.status === "IN_PROGRESS" ? "lime" : "success"} dot={r.status === "IN_PROGRESS"}>{rideStatusLabel[r.status] ?? r.status.toLowerCase()}</Badge>
                          {r.status !== "IN_PROGRESS" && fmtIn(until) && <Badge tone={until < 3_600_000 ? "lime" : "neutral"} dot={until < 3_600_000}>leaves {fmtIn(until)}</Badge>}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Badge tone="neutral">{r.seatsBooked}/{r.seatsTotal} seats booked</Badge>
                        {r.pendingRequests > 0 && <Badge tone="warning" dot>{r.pendingRequests} new {r.pendingRequests === 1 ? "request" : "requests"}</Badge>}
                        {calChip(r.id, {
                          title: `RYDO: you drive ${r.originLabel} → ${r.destinationLabel}`,
                          start: r.departAt,
                          durationSeconds: r.durationSeconds,
                          location: r.originLabel,
                          details: `${r.seatsBooked} of ${r.seatsTotal} seats booked. Open the ride in RYDO: ${webOrigin()}/drive/rides/${r.id}`,
                        })}
                        <Link href={`/drive/rides/${r.id}`} onClick={(e) => e.stopPropagation()} className="ml-auto inline-flex items-center gap-1 font-extrabold underline">
                          Open ride <Icon name="arrowRight" size={14} />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2">
                <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-surface-2"><Icon name="route" size={16} /></span> Ride history</h2>
                {driverTotals && <TimesLine items={[{ n: driverTotals.completed, label: times(driverTotals.completed, "ride completed", "rides completed"), strong: true }, { n: driverTotals.ridersCarried, label: times(driverTotals.ridersCarried, "rider carried", "riders carried") }]} />}
                <p className="-mt-1 text-sm text-muted">Rides you drove, and past rides someone had booked. <Link href="/drive" className="font-extrabold text-ink underline">Your posted rides</Link></p>
                {drove === null ? (
                  <Skeleton className="h-20" />
                ) : drove.length === 0 && driveDone.length === 0 ? (
                  <p className="text-sm text-muted">No past rides yet.</p>
                ) : (
                  <ul className="flex flex-col divide-y divide-line rounded-[22px] bg-white px-4 shadow-soft">
                    {[...driveDone.filter((r) => !drove.some((d) => d.id === r.id)).map((r) => ({ id: r.id, departAt: r.departAt, originLabel: r.originLabel, destinationLabel: r.destinationLabel, status: r.status, ridersCarried: r.seatsBooked, cancelReason: null as string | null })), ...drove].map((r) => (
                      <li key={r.id}>
                        <Link href={`/drive/rides/${r.id}`} className="group flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2"><Icon name="wheel" size={16} className="shrink-0 text-muted" /><span className="min-w-0 truncate group-hover:underline">{fmtWhen(r.departAt)} · {r.originLabel} → {r.destinationLabel}</span></span>
                          <span className="flex items-center gap-2">
                            {r.status === "COMPLETED" && <span className="text-xs font-bold text-muted">{r.ridersCarried} {r.ridersCarried === 1 ? "rider" : "riders"}</span>}
                            <Badge tone={r.status === "COMPLETED" ? "success" : r.status === "CANCELLED" ? "warning" : "neutral"}>{r.status === "COMPLETED" ? "completed" : r.status === "CANCELLED" ? "cancelled" : "over"}</Badge>
                            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-ink transition-colors group-hover:bg-line"><Icon name="arrowRight" size={16} className="transition-transform group-hover:translate-x-0.5" /></span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {droveNext && <Button variant="ghost" className="self-start" loading={moreBusy} onClick={() => more(() => loadDrove(droveNext))}>Show older rides</Button>}
              </div>
            </>
          )
        ) : bookings === null ? (
          <div className="flex flex-col gap-3" aria-label="Loading">
            <Skeleton className="h-64" />
            <Skeleton className="h-20" />
          </div>
        ) : (
          <>
            <SectionTabs value={section} onChange={(v) => { setSection(v); setOpenPast(null); setRating(null); }} counts={{ upcoming: live.length, waitlist: pending.length }} />
            {section === "upcoming" && <RegularRidesList />}
            {section === "upcoming" && <div className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-lime text-ink"><Icon name="ticket" size={16} /></span> Booked <Badge tone="neutral">{live.length}</Badge></h2>
              {live.length === 0 && (
                <EmptyState icon="ticket" title="No Booked Rides">
                  <Link href="/ride" className="font-extrabold text-ink underline">Find a ride</Link> and your PIN will show up here.
                </EmptyState>
              )}
              {live.map((b, i) => {
                const active = b.id === selected?.id;
                const until = new Date(b.ride.departAt).getTime() - now;
                return (
                  <article
                    key={b.id}
                    onClick={() => setPicked(b.id)}
                    style={{ animationDelay: `${i * 60}ms` }}
                    className={`flex animate-rise cursor-pointer flex-col gap-4 rounded-[22px] border-2 bg-white p-5 shadow-soft transition-all hover:shadow-lift ${active ? "border-ink" : "border-transparent"}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xl font-extrabold">{fmtWhen(b.ride.departAt)}</p>
                        <p className="text-sm text-muted">{b.ride.from} → {b.ride.to}</p>
                      </div>
                      <span className="flex flex-col items-end gap-1.5">
                        <Badge tone="success">{b.status === "BOARDED" ? "on board" : b.ride.status === "IN_PROGRESS" ? "driver on the way" : "confirmed"}</Badge>
                        {fmtIn(until) && <Badge tone={until < 3_600_000 ? "lime" : "neutral"} dot={until < 3_600_000}>leaves {fmtIn(until)}</Badge>}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <Avatar name={b.ride.driverName} size={64} photoUrl={b.ride.driverPhotoUrl} />
                      <span className="min-w-0 text-sm">
                        <span className="block font-extrabold">{b.ride.driverName}</span>
                        {["CONFIRMED", "BOARDED"].includes(b.status) && <Link href={`/messages/${b.ride.id}`} className="text-sm font-extrabold underline">Message driver</Link>}
                        <span className="flex flex-wrap items-center gap-1.5 text-muted">{b.ride.vehicle.color} {b.ride.vehicle.make} {b.ride.vehicle.model} <Plate plate={b.ride.vehicle.plateNumber} /></span>
                        <Badge tone={b.ride.vehicle.verified ? "success" : "warning"}>{b.ride.vehicle.verified ? "verified vehicle" : "vehicle not verified"}</Badge>
                      </span>
                      {b.ride.vehicle.photoUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={b.ride.vehicle.photoUrl} alt={`${b.ride.vehicle.make} ${b.ride.vehicle.model}`} className="ml-auto h-16 w-24 shrink-0 rounded-xl object-cover" />
                      )}
                    </div>
                    <p className="flex items-center gap-2 text-sm">
                      <Icon name="locate" size={16} className="text-muted" />
                      Meet at <span className="font-extrabold">{b.pickupLabel}</span>
                      {b.costShareEstimate ? <Badge tone="neutral">est. share ₹{Math.round(b.costShareEstimate)}</Badge> : null}
                      <span className="ml-auto">
                        {calChip(b.ride.id, {
                          title: `RYDO: ride with ${b.ride.driverName}`,
                          start: b.ride.departAt,
                          location: b.pickupLabel,
                          // No PIN: it is told to the driver only inside the car.
                          details: `Meet at ${b.pickupLabel}. ${b.ride.from} → ${b.ride.to}. Car: ${b.ride.vehicle.color} ${b.ride.vehicle.make} ${b.ride.vehicle.model}, ${b.ride.vehicle.plateNumber}. Your PIN and the live car are in RYDO: ${webOrigin()}/trips`,
                        })}
                      </span>
                    </p>
                    {active && <RiderLive rideId={b.ride.id} state={liveState} onRated={() => fetchAll().then(show)} />}
                    {b.pin && b.status === "CONFIRMED" && (
                      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-gradient-to-br from-surface to-surface-2 p-4">
                        <Pin pin={b.pin} />
                        <span className="flex max-w-xs items-start gap-2 text-sm text-muted">
                          <Icon name="shield" size={18} className="mt-0.5 text-ink" />
                          Tell this PIN to the driver only inside the car. The ride starts only with it.
                        </span>
                      </div>
                    )}
                    {b.status === "CONFIRMED" && <Button
                      variant="ghost"
                      loading={busy === b.id}
                      disabled={!!busy}
                      className="self-start"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm("Cancel this ride? Cancelling close to departure lowers your reliability score.")) act(b.id, () => api("POST", `/bookings/${b.id}/cancel`, {}), "Cancelled.");
                      }}
                    >
                      Cancel booking
                    </Button>}
                    {b.status === "CONFIRMED" && <button type="button" onClick={(e) => { e.stopPropagation(); setReporting({ id: b.id, name: b.ride.driverName }); }} className="w-fit text-sm font-extrabold text-danger underline">Driver or vehicle does not match? Cancel and report</button>}
                  </article>
                );
              })}
            </div>}

            {section === "waitlist" && <div className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFEDD5] text-[#9A3412]"><Icon name="clock" size={16} /></span> Waiting for a driver <Badge tone={pending.length ? "warning" : "neutral"}>{pending.length}</Badge></h2>
              {pending.length === 0 && (
                <EmptyState icon="clock" title="No Requests Waiting">
                  When you ask a driver for a seat, it waits here until they answer. <Link href="/ride" className="font-extrabold text-ink underline">Find a ride</Link>
                </EmptyState>
              )}
              {pending.map((r) => {
                const total = new Date(r.expiresAt).getTime() - new Date(r.createdAt).getTime();
                const left = Math.max(0, new Date(r.expiresAt).getTime() - now);
                return (
                  <article key={r.id} className="flex animate-rise flex-col gap-3 overflow-hidden rounded-[22px] bg-white p-4 shadow-soft">
                    <div className="flex flex-wrap items-center gap-3">
                      <Avatar name={r.ride.driverName} tone="orange" size={48} photoUrl={r.ride.driverPhotoUrl} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-extrabold">{r.ride.driverName} · {fmtWhen(r.ride.departAt)}</span>
                        <span className="text-sm text-muted">Pickup {r.pickupLabel}{r.matchScore ? ` · ${r.matchScore}% match` : ""}</span>
                      </span>
                      <Badge tone="warning" dot>waiting</Badge>
                      <Button variant="ghost" loading={busy === r.id} disabled={!!busy} onClick={() => act(r.id, () => api("POST", `/requests/${r.id}/cancel`), "Request cancelled.")}>Cancel</Button>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-bold text-muted">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                        <span className="block h-full rounded-full bg-orange transition-[width] duration-1000 ease-linear" style={{ width: `${total > 0 ? (left / total) * 100 : 0}%` }} />
                      </span>
                      answer due by {fmtTime(r.expiresAt)}
                    </div>
                  </article>
                );
              })}
              {recent.length > 0 && (
                <ul className="flex flex-col divide-y divide-line rounded-[22px] bg-white px-4 shadow-soft">
                  {recent.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <span className="flex items-center gap-2"><Icon name="clock" size={16} className="text-muted" />Request · {fmtWhen(r.ride.departAt)} · {r.ride.driverName}</span>
                      <Badge tone="neutral">{reqLabel[r.status]}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>}

            {section === "waitlist" && <RideAlertsList />}

            {section === "upcoming" && past.length > 0 && (
              <div className="flex flex-col gap-2">
                <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-surface-2"><Icon name="route" size={16} /></span> Recent</h2>
                <ul className="flex flex-col divide-y divide-line rounded-[22px] bg-white px-4 shadow-soft">
                  {past.map((b) => {
                    const open = openPast === b.id;
                    return (
                    <li key={b.id} className="flex flex-col gap-2 py-3 text-sm">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-controls={`trip-${b.id}`}
                          onClick={() => setOpenPast(open ? null : b.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline"
                        >
                          <Icon name="ticket" size={16} className="shrink-0 text-muted" />
                          <span className="min-w-0 truncate">{fmtWhen(b.ride.departAt)} · {b.ride.driverName}</span>
                        </button>
                        <span className="flex items-center gap-2">
                          {b.status === "COMPLETED" && !b.ride.ratedDriver && rating !== b.id && <Button variant="soft" className="h-8 px-3" onClick={() => setRating(b.id)}>★ Rate</Button>}
                          <Badge tone={b.status === "COMPLETED" ? "success" : "neutral"}>{pastLabel(b)}{b.lateCancel ? " (late)" : ""}</Badge>
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-controls={`trip-${b.id}`}
                            aria-label={open ? "Hide trip details" : "Show trip details"}
                            onClick={() => setOpenPast(open ? null : b.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-ink transition-colors hover:bg-line"
                          >
                            <Icon name="chevronDown" size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                          </button>
                        </span>
                      </span>
                      {open && <PastTripDetails b={b} label={pastLabel(b)} />}
                      {rating === b.id && (
                        <Stars
                          busy={busy === `rate${b.id}`}
                          onRate={(stars, tags) => act(`rate${b.id}`, () => api("POST", `/rides/${b.ride.id}/ratings`, { rateeMembershipId: b.ride.driverMembershipId, stars, tags }), "Thanks for rating.").then(() => setRating(null))}
                        />
                      )}
                    </li>
                    );
                  })}
                </ul>
                <button type="button" onClick={() => setSection("history")} className="w-fit text-sm font-extrabold underline">See all your past trips</button>
              </div>
            )}

            {section === "history" && (
              <div className="flex flex-col gap-2">
                <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-surface-2"><Icon name="route" size={16} /></span> Ride history</h2>
                {riderCount.totals && (
                  <TimesLine
                    items={[
                      { n: riderCount.totals.completed, label: times(riderCount.totals.completed, "ride completed", "rides completed"), strong: true },
                      { n: riderCount.totals.cancelled, label: `${riderCount.totals.cancelled} cancelled` },
                      { n: riderCount.totals.noShow, label: times(riderCount.totals.noShow, "no-show", "no-shows") },
                    ]}
                  />
                )}
                {history === null ? (
                  <Skeleton className="h-40" />
                ) : history.length === 0 ? (
                  <EmptyState icon="ticket" title="No Past Trips Yet">Trips you take show here once they are over.</EmptyState>
                ) : (
                  <ul className="flex flex-col divide-y divide-line rounded-[22px] bg-white px-4 shadow-soft">
                    {history.map((b) => {
                      const open = openPast === b.id;
                      const again = bookAgainHref(b);
                      return (
                        <li key={b.id} className="flex flex-col gap-2 py-3 text-sm">
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <button type="button" aria-expanded={open} onClick={() => setOpenPast(open ? null : b.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline">
                              <Icon name="ticket" size={16} className="shrink-0 text-muted" />
                              <span className="min-w-0 truncate">{fmtWhen(b.ride.departAt)} · {b.ride.driverName} · {b.pickupLabel} → {b.dropLabel}</span>
                            </button>
                            <span className="flex flex-wrap items-center gap-2">
                              {b.status === "COMPLETED" && !b.ride.ratedDriver && rating !== b.id && <Button variant="soft" className="h-8 px-3" onClick={() => setRating(b.id)}>★ Rate</Button>}
                              {again && <Link href={again} className="inline-flex h-8 items-center gap-1 rounded-full bg-lime px-3 text-xs font-extrabold text-ink hover:brightness-95"><Icon name="search" size={13} /> Book again</Link>}
                              <Badge tone={b.status === "COMPLETED" ? "success" : "neutral"}>{historyLabel(b.status)}</Badge>
                              <button type="button" aria-expanded={open} aria-label={open ? "Hide trip details" : "Show trip details"} onClick={() => setOpenPast(open ? null : b.id)} className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-ink transition-colors hover:bg-line">
                                <Icon name="chevronDown" size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                              </button>
                            </span>
                          </span>
                          {open && <PastTripDetails b={b} label={historyLabel(b.status)} withDriver={riderCount.withDriver[b.ride.driverMembershipId]} />}
                          {rating === b.id && (
                            <Stars
                              busy={busy === `rate${b.id}`}
                              onRate={(stars, tags) => act(`rate${b.id}`, () => api("POST", `/rides/${b.ride.id}/ratings`, { rateeMembershipId: b.ride.driverMembershipId, stars, tags }), "Thanks for rating.").then(() => { setRating(null); return loadHistory(); })}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {historyNext && <Button variant="ghost" className="self-start" loading={moreBusy} onClick={() => more(() => loadHistory(historyNext))}>Show older trips</Button>}
              </div>
            )}
          </>
        )}
      </div>

      <div className="order-first lg:order-none">
        <div className="lg:sticky lg:top-[84px]">
          <MapView routes={routes} markers={markers} vehicles={!opened && liveState.location ? [{ id: "car", at: liveState.location, label: selected?.ride.driverName }] : []} followId={!opened && liveState.live?.ride.status === "IN_PROGRESS" ? "car" : null} className="h-64 sm:h-80 lg:h-[calc(100vh-108px)]">
            {opened ? (
              <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">{fmtWhen(opened.ride.departAt)} · {opened.ride.driverName} · {openedHistory ? historyLabel(openedHistory.status) : pastLabel(openedRecent!)}</span>
            ) : selected ? (
              <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">{fmtWhen(selected.ride.departAt)} · {selected.ride.driverName}</span>
            ) : selectedDrive ? (
              <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">{fmtWhen(selectedDrive.departAt)} · you drive</span>
            ) : mode === "drive" ? (
              driving !== null && <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">The ride you drive shows here</span>
            ) : bookings !== null ? (
              <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">Your booked ride shows here</span>
            ) : null}
          </MapView>
        </div>
      </div>
      {reporting && <MismatchDialog bookingId={reporting.id} role="RIDER" who={reporting.name} onClose={() => setReporting(null)} onDone={() => { setReporting(null); router.push("/ride"); }} />}
    </section>
  );
}

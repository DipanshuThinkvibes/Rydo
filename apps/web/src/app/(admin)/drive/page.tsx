"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Place, RoutePreview } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtDay, fmtKm, fmtMin, fmtTime, fmtWhen } from "@/lib/format";
import { toPath } from "@/lib/use-now";
import { Badge, Button, Card, EmptyState, Input, Notice, PageHeader, Skeleton, Stepper, Toggle, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PlaceField, Seats, useOffices } from "@/components/trip-bits";
import { MapView, type MapMarker, type MapRoute } from "@/components/map/map-view";
import { DriverApplication, type DriverProfile } from "@/components/driver-application";

interface Vehicle { id: string; type: "CAR" | "BIKE"; carType?: "HATCHBACK" | "SEDAN" | "SUV" | null; make: string; model: string; color: string; plateNumber: string; seatCapacity: number; hasAc: boolean; isDefault: boolean }
interface Doc { id: string; kind: "DRIVING_LICENSE" | "VEHICLE_RC"; number: string | null; expiresAt: string | null; status: "PENDING" | "APPROVED" | "REJECTED"; rejectReason: string | null; vehicleId: string | null }
interface Profile { id: string; status: "PENDING" | "VERIFIED" | "REJECTED" | "EXPIRED"; vehicles: Vehicle[]; documents: Doc[] }
interface DrivingRide { id: string; direction: string; originLabel: string; destinationLabel: string; departAt: string; seatsTotal: number; seatsBooked: number; status: string; distanceMeters: number | null; durationSeconds: number | null; pendingRequests: number; route: string | null }
interface Plan { id: string; originLabel: string; destinationLabel: string; departTime: string; returnTime: string | null; daysOfWeek: number[]; oneOffDate: string | null; seats: number; womenOnly: boolean; active: boolean; upcomingRides: number }

type Msg = { tone: "ok" | "error"; text: string } | undefined;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** India date (YYYY-MM-DD) a number of days from today, for a one-off ride. Rides open up to 14 days ahead. */
const dayIso = (daysFromToday: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + daysFromToday * 86_400_000));
const field = `${fieldClass} px-3`;

export default function DrivePage() {
  const { org, reload } = useSession();
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [msg, setMsg] = useState<Msg>();

  const fetchProfile = useCallback(() => api<Profile | null>("GET", "/driver/profile"), []);
  useEffect(() => {
    if (org) {
      fetchProfile().then(
        (p) => {
          setProfile(p);
          setMsg(undefined); // a first failed try (for example while signing in) should not stay on screen once it works
        },
        () => setMsg({ tone: "error", text: "Could not load your driver profile." }),
      );
    }
  }, [org, fetchProfile]);

  if (!org || profile === undefined)
    return (
      <div className="flex max-w-3xl flex-col gap-3">
        <Skeleton className="h-12 w-48" />
        <Skeleton className="h-40" />
      </div>
    );

  return (
    <section className={`flex flex-col gap-5 ${profile?.status === "VERIFIED" ? "" : "max-w-4xl"}`}>
      <PageHeader title="Drive" sub="Offer your empty seats to colleagues on your route and share the running cost." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {profile?.status === "VERIFIED" ? (
        <Driving profile={profile} onVerifiedRoles={reload} />
      ) : (
        <>
          {!profile && (
            <Card title="Become a Driver" icon="wheel" tone="lime" className="flex flex-col gap-1">
              <p className="text-sm text-muted">Seven short steps: photo, licence, vehicle, papers, vehicle photos and safety guidelines. We check your vehicle first. When it passes, your company HR approves you and you can offer rides.</p>
            </Card>
          )}
          <DriverApplication initial={(profile as unknown as DriverProfile | null) ?? null} onVerified={() => { fetchProfile().then(setProfile); void reload(); }} />
        </>
      )}
    </section>
  );
}

function Driving({ profile, onVerifiedRoles }: { profile: Profile; onVerifiedRoles: () => Promise<void> }) {
  const offices = useOffices();
  const { features } = useSession();
  const vehicles = profile.vehicles;
  const [rides, setRides] = useState<DrivingRide[] | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState<string | null>(null);
  const [plan, setPlan] = useState({ vehicleId: (vehicles.find((v) => v.isDefault) ?? vehicles[0])?.id ?? "", departTime: "08:30", returnTime: "18:30", withReturn: true, days: [1, 2, 3, 4, 5], once: false, date: dayIso(1), seats: Math.min(3, vehicles[0]?.seatCapacity ?? 1), womenOnly: false, notes: "" });
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [preview, setPreview] = useState<(RoutePreview & { key: string }) | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);

  const fetchAll = useCallback(() => Promise.all([api<DrivingRide[]>("GET", "/rides/driving"), api<Plan[]>("GET", "/ride-plans/mine")]), []);
  const show = useCallback(([r, p]: [DrivingRide[], Plan[]]) => {
    setRides(r);
    setPlans(p);
  }, []);
  useEffect(() => {
    fetchAll().then(show, () => undefined);
    onVerifiedRoles().catch(() => undefined);
    const t = setInterval(() => fetchAll().then(show, () => undefined), 20_000);
    return () => clearInterval(t);
  }, [fetchAll, show, onVerifiedRoles]);

  // Road route preview while publishing.
  const previewKey = origin && destination ? `${origin.lat},${origin.lng}>${destination.lat},${destination.lng}` : null;
  useEffect(() => {
    if (!origin || !destination || !previewKey) return;
    const q = new URLSearchParams({ fromLat: String(origin.lat), fromLng: String(origin.lng), toLat: String(destination.lat), toLng: String(destination.lng) });
    api<RoutePreview>("GET", `/maps/route?${q}`).then((r) => setPreview({ ...r, key: previewKey }), () => undefined);
  }, [origin, destination, previewKey]);
  const livePreview = preview && preview.key === previewKey ? preview : null;

  async function act(key: string, fn: () => Promise<unknown>, ok: (r: unknown) => string) {
    setBusy(key);
    setMsg(undefined);
    try {
      const res = await fn();
      show(await fetchAll());
      setMsg({ tone: "ok", text: ok(res) });
      return true;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const publish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!origin || !destination) return setMsg({ tone: "error", text: "Choose where you start and where you go." });
    act(
      "publish",
      () =>
        api("POST", "/ride-plans", {
          vehicleId: plan.vehicleId,
          origin,
          destination,
          departTime: plan.departTime,
          returnTime: plan.withReturn ? plan.returnTime : undefined,
          ...(plan.once ? { daysOfWeek: [], oneOffDate: plan.date } : { daysOfWeek: plan.days }),
          seats: plan.seats,
          womenOnly: plan.womenOnly,
          notes: plan.notes || undefined,
        }),
      (r) => {
        const n = (r as { ridesCreated: number }).ridesCreated;
        if (!plan.once) return `Published. ${n} rides are open for the next 14 days.`;
        return n ? `Published. Your ride on ${fmtDay(`${plan.date}T12:00:00`)} is open${n > 1 ? " (with the return trip)" : ""}.` : "Saved, but no ride was opened: that time has already passed.";
      },
    ).then((ok) => ok && (setOrigin(null), setDestination(null)));
  };
  const vehicle = vehicles.find((v) => v.id === plan.vehicleId);

  const list = rides ?? [];
  // A day picked on the calendar shows that day's rides; otherwise the next ten.
  const shown = day ? list.filter((r) => localDay(r.departAt) === day) : list.slice(0, 10);
  const paths = useMemo(() => new Map((rides ?? []).map((r) => [r.id, toPath(r.route)])), [rides]);
  const focus = hover ?? shown[0]?.id ?? null;
  const focusRide = list.find((r) => r.id === focus);
  const stats = [
    { k: "Upcoming rides", v: list.length, icon: "calendar" as const },
    { k: "Seats booked", v: list.reduce((a, r) => a + r.seatsBooked, 0), icon: "users" as const },
    { k: "New requests", v: list.reduce((a, r) => a + r.pendingRequests, 0), icon: "sparkle" as const, hot: list.some((r) => r.pendingRequests > 0) },
  ];

  let routes: MapRoute[] = [];
  const markers: MapMarker[] = [];
  if (livePreview || origin || destination) {
    if (livePreview) routes = [{ id: "preview", path: toPath(livePreview.route), preview: true }];
    if (origin) markers.push({ id: "o", at: origin, kind: "pickup", label: "Start", title: origin.label });
    if (destination) markers.push({ id: "d", at: destination, kind: "drop", label: "End", title: destination.label });
  } else if (focusRide) {
    const path = paths.get(focusRide.id) ?? [];
    routes = [{ id: focusRide.id, path, active: true }];
    if (path.length) {
      markers.push({ id: "s", at: path[0], kind: "start", title: focusRide.originLabel });
      markers.push({ id: "e", at: path[path.length - 1], kind: "end", title: focusRide.destinationLabel });
    }
  } else {
    offices.forEach((o) => markers.push({ id: o.id, at: o, kind: "office", title: o.name }));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)] xl:grid-cols-[minmax(0,1fr)_500px]">
      <div className="flex min-w-0 flex-col gap-6">
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <div className="grid grid-cols-3 gap-3">
          {stats.map((s, i) => (
            <div key={s.k} style={{ animationDelay: `${i * 60}ms` }} className={`flex animate-rise flex-col gap-2 rounded-[22px] p-4 shadow-soft ${s.hot ? "bg-lime" : "bg-white"}`}>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${s.hot ? "bg-ink text-lime" : "bg-surface-2"}`}><Icon name={s.icon} size={18} /></span>
              <span className="text-3xl font-extrabold tabular-nums">{rides ? s.v : "–"}</span>
              <span className="text-base font-extrabold text-ink/80">{s.k}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold">
            My Upcoming Rides
            {day && <button type="button" onClick={() => setDay(null)} className="inline-flex items-center gap-1 rounded-full bg-ink px-3 py-1 text-xs font-extrabold text-lime">{fmtDay(`${day}T12:00:00`)} <Icon name="x" size={12} /></button>}
          </h2>
          {rides !== null && list.length > 0 && <RideCalendar rides={list} selected={day} onPick={(d) => setDay(d === day ? null : d)} />}
          {day && shown.length === 0 && <p className="rounded-2xl bg-surface p-4 text-sm text-muted">No ride on this day.</p>}
          {rides === null && [0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}
          {rides !== null && list.length === 0 && <EmptyState icon="route" title="No Rides Yet">Publish your daily route below. Rides open for the next 14 days.</EmptyState>}
          <ul className="flex flex-col gap-2">
            {shown.map((r, i) => (
              <li key={r.id} style={{ animationDelay: `${i * 40}ms` }} className="animate-rise">
                <Link
                  href={`/drive/rides/${r.id}`}
                  onMouseEnter={() => setHover(r.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(r.id)}
                  className={`group flex items-center gap-4 rounded-[22px] border-2 bg-white p-3 pr-4 shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-lift ${focus === r.id && !origin && !destination ? "border-ink" : "border-transparent"}`}
                >
                  <span className={`flex h-14 w-16 shrink-0 flex-col items-center justify-center rounded-2xl ${r.direction === "TO_OFFICE" ? "bg-ink text-white" : "bg-surface-2"}`}>
                    <span className="text-base font-extrabold leading-none">{fmtTime(r.departAt).replace(/\s?[ap]m/i, "")}</span>
                    <span className={`mt-1 text-[10px] font-bold uppercase ${r.direction === "TO_OFFICE" ? "text-lime" : "text-muted"}`}>{fmtDay(r.departAt).split(",")[0]} {fmtTime(r.departAt).slice(-2)}</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2 font-extrabold">
                      <Icon name={r.direction === "TO_OFFICE" ? "building" : "route"} size={16} className="text-muted" />
                      {r.direction === "TO_OFFICE" ? "To office" : r.direction === "TO_HOME" ? "Back home" : r.destinationLabel}
                    </span>
                    <span className="truncate text-sm text-muted">{r.originLabel} → {r.destinationLabel} · {fmtKm(r.distanceMeters)} · {fmtMin(r.durationSeconds)}</span>
                  </span>
                  {r.pendingRequests > 0 && <Badge tone="warning" dot>{r.pendingRequests} new</Badge>}
                  <Seats booked={r.seatsBooked} total={r.seatsTotal} />
                  <Icon name="arrowRight" size={18} className="text-muted transition-transform group-hover:translate-x-1" />
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <Card title="Publish a Ride" sub="Your daily route: riders on the way can ask for a seat." icon="route" tone="lime" aside={livePreview && <Badge tone="lime">{fmtKm(livePreview.distanceMeters)} · {fmtMin(livePreview.durationSeconds)} drive</Badge>}>
          <form onSubmit={publish} className="flex flex-col gap-4">
            <FormStep n={1} title="Route" hint="Where you start and where you go.">
              <div className="relative flex flex-col gap-3 pl-6">
                <span aria-hidden="true" className="absolute bottom-10 left-[7px] top-10 w-0.5 rounded-full bg-gradient-to-b from-lime to-ink/40" />
                <span aria-hidden="true" className="absolute left-0 top-9 h-4 w-4 rounded-full border-[3px] border-lime bg-white" />
                <span aria-hidden="true" className="absolute bottom-9 left-0 h-4 w-4 rounded-full border-[3px] border-ink bg-white" />
                <PlaceField label="From" value={origin} onChange={setOrigin} offices={offices} marker="start" allowLocate />
                <PlaceField label="To" value={destination} onChange={setDestination} offices={offices} marker="end" />
              </div>
            </FormStep>

            <FormStep n={2} title="Schedule" hint="Your times and the days you drive.">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 rounded-2xl bg-white p-3 text-sm font-bold ring-1 ring-line/70">
                  <span className="flex items-center gap-2"><Icon name="clock" size={15} /> Leave at</span>
                  <input type="time" required value={plan.departTime} onChange={(e) => setPlan({ ...plan, departTime: e.target.value })} className={field} />
                </label>
                <label className={`flex flex-col gap-1.5 rounded-2xl bg-white p-3 text-sm font-bold ring-1 transition-colors ${plan.withReturn ? "ring-lime" : "ring-line/70"}`}>
                  <span className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[#0B1426]" checked={plan.withReturn} onChange={(e) => setPlan({ ...plan, withReturn: e.target.checked })} /> Return trip at</span>
                  <input type="time" disabled={!plan.withReturn} value={plan.returnTime} onChange={(e) => setPlan({ ...plan, returnTime: e.target.value })} className={`${field} disabled:opacity-50`} />
                </label>
              </div>
              <div role="radiogroup" aria-label="How often" className="grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 ring-1 ring-line/70">
                {[
                  { once: false, label: "Every week", icon: "route" as const },
                  { once: true, label: "Just once", icon: "calendar" as const },
                ].map((o) => (
                  <button key={o.label} type="button" role="radio" aria-checked={plan.once === o.once} onClick={() => setPlan({ ...plan, once: o.once })} className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-extrabold transition-colors ${plan.once === o.once ? "bg-ink text-lime" : "text-muted hover:text-ink"}`}>
                    <Icon name={o.icon} size={15} /> {o.label}
                  </button>
                ))}
              </div>
              {plan.once ? (
                <label className="flex flex-col gap-1.5 rounded-2xl bg-white p-3 text-sm font-bold ring-1 ring-line/70">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2"><Icon name="calendar" size={15} /> Date</span>
                    <span className="flex gap-1">
                      {[{ d: 0, t: "Today" }, { d: 1, t: "Tomorrow" }].map((x) => (
                        <button key={x.t} type="button" onClick={() => setPlan({ ...plan, date: dayIso(x.d) })} className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${plan.date === dayIso(x.d) ? "bg-ink text-lime" : "bg-surface-2 text-muted hover:text-ink"}`}>{x.t}</button>
                      ))}
                    </span>
                  </span>
                  <input type="date" required min={dayIso(0)} max={dayIso(13)} value={plan.date} onChange={(e) => setPlan({ ...plan, date: e.target.value })} className={field} />
                </label>
              ) : (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 flex w-full items-center justify-between text-sm font-bold">
                  <span>Repeat on</span>
                  <span className="text-xs font-bold text-muted">{plan.days.length} {plan.days.length === 1 ? "day" : "days"} a week</span>
                </legend>
                <div className="grid grid-cols-7 gap-1.5">
                  {DAYS.map((d, i) => {
                    const on = plan.days.includes(i + 1);
                    return (
                      <button key={d} type="button" aria-pressed={on} onClick={() => setPlan({ ...plan, days: on ? plan.days.filter((x) => x !== i + 1) : [...plan.days, i + 1].sort() })} className={`h-12 rounded-2xl text-sm font-extrabold transition-all active:scale-95 ${on ? "bg-ink text-lime shadow-[0_6px_14px_rgba(11,20,38,.2)]" : "bg-white text-muted ring-1 ring-line/70 hover:text-ink"}`}>
                        {d}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              )}
            </FormStep>

            <FormStep n={3} title="Ride details" hint="Your car, free seats and a note.">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <label className="flex flex-col gap-1.5 rounded-2xl bg-white p-3 text-sm font-bold ring-1 ring-line/70">
                  <span className="flex items-center gap-2"><Icon name="wheel" size={15} /> Vehicle</span>
                  <select className={field} value={plan.vehicleId} onChange={(e) => setPlan({ ...plan, vehicleId: e.target.value })}>
                    {vehicles.map((v) => <option key={v.id} value={v.id}>{v.make} {v.model} · {v.plateNumber}</option>)}
                  </select>
                </label>
                <div className="flex flex-col gap-1.5 rounded-2xl bg-white p-3 text-sm font-bold ring-1 ring-line/70">
                  <span>Seats to offer</span>
                  <Stepper label="Seats" value={plan.seats} onChange={(n) => setPlan({ ...plan, seats: n })} min={1} max={vehicle?.seatCapacity ?? 1} />
                </div>
              </div>
              <div className={`rounded-2xl bg-white px-4 py-1 ring-1 ring-line/70 ${features.womenOnly ? "" : "hidden"}`}>
                <Toggle label="Women riders only" hint="Only women colleagues can book" checked={plan.womenOnly} onChange={(v) => setPlan({ ...plan, womenOnly: v })} />
              </div>
              <Input id="notes" label="Note for riders (optional)" maxLength={200} placeholder="e.g. Pickup from the bus stop only" value={plan.notes} onChange={(e) => setPlan({ ...plan, notes: e.target.value })} />
            </FormStep>

            <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[22px] bg-ink p-4 text-white">
              <span aria-hidden="true" className="pointer-events-none absolute -left-10 -top-12 h-32 w-32 rounded-full bg-lime/20 blur-3xl" />
              <div className="relative flex flex-wrap gap-2 text-xs font-bold">
                <span className="rounded-full bg-white/10 px-3 py-1.5">{plan.departTime || "--:--"}{plan.withReturn && plan.returnTime ? ` · back ${plan.returnTime}` : ""}</span>
                <span className="rounded-full bg-white/10 px-3 py-1.5">{plan.once ? (plan.date ? `Once · ${fmtDay(`${plan.date}T12:00:00`)}` : "No date picked") : plan.days.length ? plan.days.map((d) => DAYS[d - 1]).join(" ") : "No days picked"}</span>
                <span className="rounded-full bg-white/10 px-3 py-1.5">{plan.seats} {plan.seats === 1 ? "seat" : "seats"}</span>
              </div>
              <Button type="submit" variant="lime" loading={busy === "publish"} disabled={!!busy || (plan.once ? !plan.date : plan.days.length === 0)} className="relative h-12 text-base">
                Publish ride <Icon name="arrowRight" size={18} />
              </Button>
            </div>
          </form>
        </Card>

        {plans.some((p) => p.active) && (
          <div className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon name="calendar" size={18} /> My Ride Plans</h2>
            {plans.filter((p) => p.active).map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-[22px] bg-white p-4 shadow-soft ring-1 ring-line/70">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2"><Icon name="calendar" size={18} /></span>
                <Link href={`/drive/plans/${p.id}`} className="group flex min-w-0 flex-1 flex-col">
                  <span className="font-extrabold group-hover:underline">{p.daysOfWeek.map((d) => DAYS[d - 1]).join(", ") || p.oneOffDate} · {p.departTime}{p.returnTime ? `, back ${p.returnTime}` : ""}</span>
                  <span className="text-sm text-muted">{p.originLabel} → {p.destinationLabel} · {p.seats} seats · {p.upcomingRides} upcoming rides{p.womenOnly ? " · women only" : ""}</span>
                </Link>
                <Link href={`/drive/plans/${p.id}`} className="inline-flex h-10 items-center rounded-2xl bg-surface-2 px-4 text-sm font-extrabold hover:bg-line">Edit</Link>
                <Button variant="ghost" loading={busy === p.id} disabled={!!busy} onClick={() => confirm("Stop this plan? Its future rides are cancelled.") && act(p.id, () => api("DELETE", `/ride-plans/${p.id}`), (r) => `Stopped. ${(r as { cancelledRides: number }).cancelledRides} future rides cancelled.`)}>Stop</Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="order-first lg:order-none">
        <div className="lg:sticky lg:top-[84px]">
          <MapView routes={routes} markers={markers} className="h-64 sm:h-80 lg:h-[calc(100vh-108px)]">
            <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">
              {origin || destination ? (livePreview ? "Route preview" : "Pick both ends to preview the route") : focusRide ? `${fmtWhen(focusRide.departAt)} · ${focusRide.direction === "TO_OFFICE" ? "to office" : "back home"}` : "Your company offices"}
            </span>
          </MapView>
        </div>
      </div>
    </div>
  );
}
/** "2026-11-28" for a time, in India. */
const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** Four weeks from this Monday: each day shows how many rides you drive and how full they are; tap a day to list its rides. */
function RideCalendar({ rides, selected, onPick }: { rides: DrivingRide[]; selected: string | null; onPick: (d: string) => void }) {
  const today = localDay(new Date().toISOString());
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const days = Array.from({ length: 28 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
  const byDay = new Map<string, DrivingRide[]>();
  for (const r of rides) {
    const k = localDay(r.departAt);
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  const month = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { month: "short" });
  return (
    <div className="flex flex-col gap-3 rounded-[22px] bg-white p-4 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-extrabold"><Icon name="calendar" size={17} /> {month(days[0])}{month(days[0]) !== month(days[27]) ? ` – ${month(days[27])}` : ""}</span>
        <span className="flex flex-wrap gap-3 text-xs font-bold text-muted">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-ink" /> ride</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-lime" /> seat booked</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-orange" /> new request</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-lime ring-1 ring-ink/20" /> today</span>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-extrabold uppercase tracking-wider text-muted">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          const past = d < today;
          const asks = list.reduce((n, r) => n + r.pendingRequests, 0);
          const seats = list.reduce((n, r) => n + r.seatsBooked, 0);
          const total = list.reduce((n, r) => n + r.seatsTotal, 0);
          const on = d === selected;
          return (
            <button
              key={d}
              type="button"
              disabled={past && !list.length}
              onClick={() => onPick(d)}
              aria-pressed={on}
              aria-label={`${d}: ${list.length} ${list.length === 1 ? "ride" : "rides"}`}
              title={list.length ? `${list.map((r) => fmtTime(r.departAt)).join(", ")} · ${seats}/${total} seats booked` : undefined}
              style={{ animationDelay: `${i * 12}ms` }}
              className={`relative flex aspect-square animate-rise flex-col items-center justify-center gap-1 rounded-2xl p-1 text-sm font-extrabold transition-all ${list.length ? "bg-ink text-white hover:-translate-y-0.5 hover:shadow-lift" : past ? "bg-surface text-muted/50" : "bg-surface hover:bg-surface-2"} ${on ? "ring-[3px] ring-lime ring-offset-2" : ""}`}
            >
              {d === today && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-lime ring-2 ring-white" />}
              {asks > 0 && <span className="absolute left-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-orange px-1 text-[10px] text-white">{asks}</span>}
              <span className="text-base leading-none">{Number(d.slice(8))}</span>
              {list.length > 0 && <span className="flex gap-0.5">{list.slice(0, 3).map((r) => <span key={r.id} className={`h-1.5 w-1.5 rounded-full ${r.seatsBooked ? "bg-lime" : "bg-white/60"}`} />)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** One numbered block of the publish form. */
function FormStep({ n, title, hint, children }: { n: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-[22px] bg-surface p-4 ring-1 ring-line/60 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink text-sm font-extrabold text-lime">{n}</span>
        <div>
          <h3 className="font-extrabold leading-tight">{title}</h3>
          <p className="text-xs text-muted">{hint}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

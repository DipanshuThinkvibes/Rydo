"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AROUND_RADIUS_METERS, aroundRadiusLabel, RIDE_DAYS_AHEAD, RIDER_SEATS, type Place, type RideAlternatives, type RideAround, type RideMatch, RIDE_PREFERENCE_LABEL } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtDay, fmtTime, isoDay, nextWorkday, nowHHMM } from "@/lib/format";
import { toPath } from "@/lib/use-now";
import { Avatar, Badge, Button, EmptyState, Notice, PageHeader, Ring, Skeleton, Toggle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { EndSquare, PlaceField, Plate, StartDot, useOffices } from "@/components/trip-bits";
import { MapView, type MapMarker, type MapRoute } from "@/components/map/map-view";

/** "08:30" ± 30 minutes, kept inside the day. */
const shift = (t: string, min: number) => {
  const [h, m] = t.split(":").map(Number);
  const v = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + min));
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};
const to24 = (h12: number, min: string, half: "AM" | "PM") => `${String((h12 % 12) + (half === "PM" ? 12 : 0)).padStart(2, "0")}:${min}`;
/** "17:05" → "5:05 PM". */
const label12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
const distText =(m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
/** A rider always asks for one seat. */
const seats = RIDER_SEATS;
const pickField = "h-12 rounded-2xl border-[1.5px] border-line-strong bg-white px-3 text-base font-extrabold outline-none focus:border-ink";

export default function FindRidePage() {
  const { org, features } = useSession();
  const offices = useOffices();
  const [pickup, setPickup] = useState<Place | null>(null);
  const [drop, setDrop] = useState<Place | null>(null);
  const [date, setDate] = useState(nextWorkday);
  const [hour, setHour] = useState(8);
  const [minute, setMinute] = useState("30");
  const [half, setHalf] = useState<"AM" | "PM">("AM");
  /** When do you need a ride? Now: today, leaving within the next hour. Later: pick a day and time. */
  const [timing, setTiming] = useState<"NOW" | "LATER">("NOW");
  const [nowAt, setNowAt] = useState(nowHHMM);
  const isNow = timing === "NOW";
  const at = isNow ? nowAt : to24(hour, minute, half);
  const day = isNow ? isoDay(0) : date;
  const from = isNow ? nowAt : shift(at, -30);
  const to = isNow ? shift(nowAt, 60) : shift(at, 30);
  const whenText = isNow ? `Today · leaving now, up to ${label12(to)}` : `${fmtDay(`${date}T12:00:00+05:30`)} · around ${hour}:${minute} ${half}, give or take 30 minutes`;
  const chooseTiming = (t: "NOW" | "LATER") => {
    setTiming(t);
    if (t === "NOW") setNowAt(nowHHMM());
  };
  const [vehicleType, setVehicleType] = useState<"" | "CAR" | "BIKE">("CAR");
  const [womenOnly, setWomenOnly] = useState(false);
  const [autoRematch, setAutoRematch] = useState(true);
  const [results, setResults] = useState<RideMatch[] | null>(null);
  const [requested, setRequested] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [requesting, setRequesting] = useState<string | null>(null);
  const [fav, setFav] = useState<Record<string, boolean>>({});
  const [autoAsk, setAutoAsk] = useState(true);
  const [waiting, setWaiting] = useState<"idle" | "busy" | "done">("idle");
  const [alerting, setAlerting] = useState<"idle" | "busy" | "done">("idle");
  const [regular, setRegular] = useState<Record<string, "busy" | "sent">>({});
  /** More ideas when the search finds fewer than 3 rides: the same day at other times, and the next two days. */
  const [ideas, setIdeas] = useState<RideAlternatives | null>(null);
  const [ideasBusy, setIdeasBusy] = useState(false);
  /** Rides passing within 500 m of the pickup at the chosen day and time, drawn as car and bike icons (any direction). */
  const [around, setAround] = useState<{ key: string; list: RideAround[] } | null>(null);
  const aroundKey = pickup ? [pickup.lat.toFixed(5), pickup.lng.toFixed(5), day, from, to].join("|") : null;
  useEffect(() => {
    if (!org || !pickup || !aroundKey) return;
    const q = new URLSearchParams({ lat: String(pickup.lat), lng: String(pickup.lng), date: day, fromTime: from, toTime: to, radius: String(AROUND_RADIUS_METERS) });
    let live = true;
    api<RideAround[]>("GET", `/rides/around?${q}`).then((list) => live && setAround({ key: aroundKey, list }), () => live && setAround({ key: aroundKey, list: [] }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- aroundKey already holds the pickup spot, day and window
  }, [org, aroundKey]);
  const aroundList = around && around.key === aroundKey ? around.list : null;

  async function toggleFav(m: RideMatch) {
    const on = !(fav[m.driver.membershipId] ?? m.preferred);
    setFav((f) => ({ ...f, [m.driver.membershipId]: on }));
    try {
      if (on) await api("POST", "/me/preferred-drivers", { driverMembershipId: m.driver.membershipId });
      else await api("DELETE", `/me/preferred-drivers/${m.driver.membershipId}`);
      setMsg({ tone: "ok", text: on ? `${m.driver.name.replace(/\.$/, "")} is now a preferred driver. Their rides show first.` : "Removed from preferred drivers." });
    } catch (err) {
      setFav((f) => ({ ...f, [m.driver.membershipId]: !on }));
      setMsg({ tone: "error", text: err instanceof RequestError ? err.message : "That didn't work." });
    }
  }

  async function joinWaitlist() {
    if (!pickup || !drop) return;
    setWaiting("busy");
    try {
      const w = await api<{ status: string }>("POST", "/me/waitlist", { pickup, drop, date: day, fromTime: from, toTime: to, seats, vehicleType: vehicleType || undefined, womenOnly, autoRequest: autoAsk });
      setWaiting("done");
      setMsg({
        tone: "ok",
        text:
          w.status === "MATCHED"
            ? "A seat just opened, and we sent the request for you. See My trips."
            : autoAsk
              ? "You're on the waitlist. When a seat opens we'll ask the driver for you."
              : "You're on the waitlist. We'll tell you when a seat opens.",
      });
    } catch (err) {
      setWaiting("idle");
      setMsg({ tone: "error", text: err instanceof RequestError ? err.message : "That didn't work." });
    }
  }
  /** A standing alert: tell me about new rides on this route, Monday to Friday, in this time window. */
  async function addAlert() {
    if (!pickup || !drop) return;
    setAlerting("busy");
    try {
      await api("POST", "/me/ride-alerts", { pickup, drop, daysOfWeek: [1, 2, 3, 4, 5], fromTime: from, toTime: to, vehicleType: vehicleType || undefined, womenOnly });
      setAlerting("done");
      setMsg({ tone: "ok", text: `Ride alert on. When a colleague posts a new ride on this route on a weekday around ${label12(at)}, you get a notification. See your alerts in My trips.` });
    } catch (err) {
      setAlerting("idle");
      setMsg({ tone: "error", text: err instanceof RequestError ? err.message : "That didn't work." });
    }
  }

  /** Ride this driver's posted ride every day it runs: the driver says yes once, then seats are booked for me. */
  async function askRegular(m: RideMatch) {
    if (!pickup || !drop) return;
    setRegular((x) => ({ ...x, [m.rideId]: "busy" }));
    setMsg(undefined);
    try {
      await api("POST", `/rides/${m.rideId}/regular`, { pickup, drop });
      setRegular((x) => ({ ...x, [m.rideId]: "sent" }));
      setMsg({ tone: "ok", text: `Asked ${m.driver.name.replace(/.$/, "")} to take you regularly. Once they say yes, your seat is booked on each of their rides at this time.` });
    } catch (err) {
      setRegular((x) => {
        const next = { ...x };
        delete next[m.rideId];
        return next;
      });
      setMsg({ tone: "error", text: err instanceof RequestError ? err.message : "That didn't work." });
    }
  }
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [spin, setSpin] = useState(0);

  async function runSearch(p: Place | null, d: Place | null, opts: { day?: string; time?: string } = {}) {
    setWaiting("idle");
    setAlerting("idle");
    if (!p || !d) return setMsg({ tone: "error", text: "Choose both pickup and drop." });
    // "Book again" passes its own time; otherwise the Now / Later window on screen.
    const fromTime = opts.time ? shift(opts.time, -30) : from;
    const toTime = opts.time ? shift(opts.time, 30) : to;
    const body = { pickup: p, drop: d, date: opts.day ?? day, fromTime, toTime, seats, vehicleType: vehicleType || undefined, womenOnly };
    setBusy(true);
    setMsg(undefined);
    setSelected(null);
    setIdeas(null);
    try {
      const r = await api<RideMatch[]>("POST", "/rides/search", body);
      setResults(r);
      setSelected(r[0]?.rideId ?? null);
      // Few rides: look for the same trip at other times and on the next two days.
      if (r.filter((m) => !m.nearby).length < 3) {
        setIdeasBusy(true);
        api<RideAlternatives>("POST", "/rides/search/alternatives", body)
          .then((a) => setIdeas({ sameDay: a.sameDay.filter((m) => !r.some((x) => x.rideId === m.rideId)), nextDays: a.nextDays }), () => setIdeas(null))
          .finally(() => setIdeasBusy(false));
      }
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof RequestError ? err.message : "Search failed." });
    } finally {
      setBusy(false);
    }
  }
  function search(e: React.FormEvent) {
    e.preventDefault();
    return runSearch(pickup, drop);
  }

  // "Book again" from a past trip: /ride?pLat=..&pLng=..&pLabel=..&dLat=..&dLng=..&dLabel=..&time=HH:MM fills the form and searches the next workday.
  const again = useRef(false);
  useEffect(() => {
    if (again.current) return;
    again.current = true;
    const q = new URLSearchParams(window.location.search);
    const num = (k: string) => Number(q.get(k));
    if (!q.get("pLat") || !q.get("dLat")) {
      // No trip given: start from where the person is now (the browser asks once), so nearby rides show straight away.
      navigator.geolocation?.getCurrentPosition(
        (pos) => {
          const spot = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) };
          setPickup((cur) => cur ?? { label: "My current location", ...spot });
          api<{ label: string }>("GET", `/maps/reverse?lat=${spot.lat}&lng=${spot.lng}`).then((r) => setPickup((cur) => (cur && cur.lat === spot.lat && cur.lng === spot.lng ? { ...cur, label: r.label } : cur)), () => undefined);
        },
        () => undefined,
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
      );
      return;
    }
    const p = { label: q.get("pLabel") || "Pickup", lat: num("pLat"), lng: num("pLng") };
    const d = { label: q.get("dLabel") || "Drop", lat: num("dLat"), lng: num("dLng") };
    if (![p.lat, p.lng, d.lat, d.lng].every(Number.isFinite)) return;
    const time = /^\d{2}:\d{2}$/.test(q.get("time") ?? "") ? q.get("time")! : null;
    // A ride alert names the day of the new ride.
    const dq = q.get("date") ?? "";
    const day = /^\d{4}-\d{2}-\d{2}$/.test(dq) && dq >= isoDay(0) && dq <= isoDay(RIDE_DAYS_AHEAD - 1) ? dq : undefined;
    /* eslint-disable react-hooks/set-state-in-effect -- filling the form once from the "Book again" link */
    setPickup(p);
    setDrop(d);
    setTiming("LATER");
    setDate(day ?? date);
    if (time) {
      const [h, m] = time.split(":").map(Number);
      setHour(h % 12 || 12);
      setMinute(String(Math.round(m / 15) * 15 % 60).padStart(2, "0"));
      setHalf(h >= 12 ? "PM" : "AM");
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    window.history.replaceState(null, "", "/ride");
    // Book again is always "Later": that day (or the next workday) at the trip's time, or the default time.
    void runSearch(p, d, { day: day ?? date, time: time ? to24(Number(time.slice(0, 2)) % 12 || 12, String(Math.round(Number(time.slice(3)) / 15) * 15 % 60).padStart(2, "0"), Number(time.slice(0, 2)) >= 12 ? "PM" : "AM") : to24(hour, minute, half) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  async function request(m: RideMatch) {
    setRequesting(m.rideId);
    setMsg(undefined);
    try {
      const r = await api<{ status: string }>("POST", `/rides/${m.rideId}/requests`, { pickup, drop, seats, autoRematch });
      setRequested((x) => ({ ...x, [m.rideId]: r.status }));
      const who = m.driver.name.replace(/\.$/, "");
      setMsg({ tone: "ok", text: r.status === "ACCEPTED" ? `Booked with ${who}. See it in My trips.` : `Request sent to ${who}. You'll get a notification when they answer.` });
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof RequestError ? err.message : "That didn't work." });
    } finally {
      setRequesting(null);
    }
  }

  /** Every ride on screen: the results, then the ideas for other times and days. */
  const shown = useMemo(() => [...(results ?? []), ...(ideas?.sameDay ?? []), ...(ideas?.nextDays.flatMap((d) => d.rides) ?? [])], [results, ideas]);
  const paths = useMemo(() => new Map(shown.map((m) => [m.rideId, toPath(m.route)])), [shown]);
  const activeId = hovered ?? selected;
  const activeRide = shown.find((m) => m.rideId === activeId);

  const routes: MapRoute[] = shown.map((m) => ({ id: m.rideId, path: paths.get(m.rideId) ?? [], active: m.rideId === activeId }));
  const markers: MapMarker[] = [];
  // A nearby suggestion: show where to meet and where to leave the car on the driver's route.
  if (activeRide?.nearby) {
    if (activeRide.pickupDistanceMeters >= 50) markers.push({ id: "meet", at: activeRide.pickupPoint, kind: "request", label: "IN", title: "Meet the car here" });
    if (activeRide.dropDistanceMeters >= 50) markers.push({ id: "leave", at: activeRide.dropPoint, kind: "request", label: "OUT", title: "Leave the car here" });
  }
  // Before a search: the area around the pickup, with the cars and bikes that pass through it.
  const circles = pickup && !results ? [{ id: "around", center: { lat: pickup.lat, lng: pickup.lng }, radius: AROUND_RADIUS_METERS }] : [];
  if (pickup && !results) {
    for (const r of aroundList ?? []) markers.push({ id: `around-${r.rideId}`, at: r.at, kind: r.type === "BIKE" ? "bike" : "car", title: `${r.type === "BIKE" ? "Bike" : "Car"} passing about ${fmtTime(r.passesAt)} · ${r.seatsLeft} ${r.seatsLeft === 1 ? "seat" : "seats"} free${r.womenOnly ? " · women-only" : ""}` });
  }
  const cars = aroundList?.filter((r) => r.type === "CAR").length ?? 0;
  const bikes = aroundList?.filter((r) => r.type === "BIKE").length ?? 0;
  const aroundText = !aroundList ? "Looking for rides near your pickup…" : aroundList.length === 0 ? `No rides pass within ${aroundRadiusLabel()} around this time` : `${[cars && `${cars} ${cars === 1 ? "car" : "cars"}`, bikes && `${bikes} ${bikes === 1 ? "bike" : "bikes"}`].filter(Boolean).join(" and ")} ${aroundList.length === 1 ? "passes" : "pass"} within ${aroundRadiusLabel()} around this time`;
  if (pickup) markers.push({ id: "pickup", at: pickup, kind: "pickup", label: "Pickup", title: `${pickup.label}. Drag to move.`, draggable: true });
  if (drop) markers.push({ id: "drop", at: drop, kind: "drop", label: "Drop", title: `${drop.label}. Drag to move.`, draggable: true });
  if (!pickup && !drop) offices.forEach((o) => markers.push({ id: `office-${o.id}`, at: o, kind: "office", title: o.name }));

  if (!org) return null;

  /** The person dragged the pickup or drop pin: use the new spot, name it from the map, and ask them to search again. */
  const movePin = (id: string, at: { lat: number; lng: number }) => {
    const set = id === "pickup" ? setPickup : id === "drop" ? setDrop : null;
    if (!set) return;
    const spot = { lat: Number(at.lat.toFixed(6)), lng: Number(at.lng.toFixed(6)) };
    set({ label: "Pinned location", ...spot });
    if (results) {
      setResults(null);
      setSelected(null);
      setMsg({ tone: "ok", text: `${id === "pickup" ? "Pickup" : "Drop"} moved. Press Search to see rides from the new spot.` });
    }
    api<{ label: string }>("GET", `/maps/reverse?lat=${spot.lat}&lng=${spot.lng}`).then((r) => set((cur) => (cur && cur.lat === spot.lat && cur.lng === spot.lng ? { ...cur, label: r.label } : cur)), () => undefined);
  };
  const swap = () => {
    setPickup(drop);
    setDrop(pickup);
    setSpin((s) => s + 180);
    // Results on screen: search the trip the other way round straight away.
    if (results && pickup && drop) void runSearch(drop, pickup);
  };

  /** One ride card: in the results, among the suggestions, or among the ideas for other times and days. */
  const card = (m: RideMatch, i: number, best: boolean, showDay: boolean) => {
    const state = requested[m.rideId] ?? m.requestStatus ?? undefined;
    const active = m.rideId === activeId;
    return (
                <article
                  key={m.rideId}
                  id={`ride-${m.rideId}`}
                  onMouseEnter={() => setHovered(m.rideId)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => setSelected(m.rideId)}
                  style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}
                  className={`flex animate-rise cursor-pointer flex-col gap-4 rounded-[22px] border-2 bg-white p-4 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift ${active ? "border-ink" : "border-transparent"}`}
                >
                  <div className="flex items-center gap-3">
                    <Avatar name={m.driver.name} size={56} photoUrl={m.driver.photoUrl} verified={m.driver.verified} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-2 font-extrabold">
                        <span className="truncate">{m.driver.name}</span>
                        {m.driver.rating ? <span className="text-sm text-muted">★ {m.driver.rating.toFixed(1)}</span> : <Badge tone="neutral">new</Badge>}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                        {m.vehicle.color} {m.vehicle.make} {m.vehicle.model} <Plate plate={m.vehicle.plateNumber} />
                        {m.vehicle.verified && <Badge tone="success">verified vehicle</Badge>}
                        {m.otherCompany && m.company && <Badge tone="neutral">{m.company}</Badge>}
                      </span>
                    </span>
                    {(() => {
                      const on = fav[m.driver.membershipId] ?? m.preferred;
                      return (
                        <button type="button" onClick={(e) => (e.stopPropagation(), toggleFav(m))} aria-pressed={on} aria-label={on ? "Remove preferred driver" : "Save as preferred driver"} title={on ? "Preferred driver" : "Save as preferred driver"} className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg transition-transform hover:scale-110 ${on ? "bg-red-50 text-danger" : "bg-surface-2 text-muted"}`}>
                          {on ? "♥" : "♡"}
                        </button>
                      );
                    })()}
                    <Ring value={m.score / 100} tone={best ? "lime" : "ink"}>
                      <span className="text-sm font-extrabold">{m.score}<span className="text-[10px]">%</span></span>
                    </Ring>
                  </div>

                  <ol className="relative flex flex-col gap-2.5 pl-6 text-sm">
                    <span aria-hidden="true" className="absolute bottom-2 left-[6px] top-2 border-l-2 border-dotted border-line-strong" />
                    <li className="relative">
                      <span className="absolute -left-6 top-0.5"><StartDot /></span>
                      <span className="font-extrabold">Pickup ~{fmtTime(m.pickupEta)}</span>
                      <span className="text-muted"> · {m.pickupDistanceMeters < 50 ? "right on the route" : m.nearby ? `meet the car ${distText(m.pickupDistanceMeters)} away` : `${distText(m.pickupDistanceMeters)} from the route`}</span>
                    </li>
                    <li className="relative">
                      <span className="absolute -left-6 top-0.5"><EndSquare /></span>
                      <span className="font-extrabold">Drop ~{fmtTime(m.dropEta)}</span>
                      <span className="text-muted"> · {m.dropDistanceMeters < 50 ? "at your stop" : m.nearby ? `leaves you ${distText(m.dropDistanceMeters)} from your stop` : `${distText(m.dropDistanceMeters)} walk`}</span>
                    </li>
                  </ol>

                  <div className="flex flex-wrap gap-1.5">
                    {best && <Badge tone="lime">best match</Badge>}
                    {m.nearby && <Badge tone="warning">nearby suggestion</Badge>}
                    {showDay && <Badge tone="ink">{fmtDay(m.departAt)}</Badge>}
                    {m.womenOnly && <Badge tone="warning">women-only</Badge>}
                    <Badge tone="neutral">{m.seatsLeft} {m.seatsLeft === 1 ? "seat" : "seats"} left</Badge>
                    <Badge tone="neutral">leaves {fmtTime(m.departAt)}</Badge>
                    {m.vehicle.hasAc && <Badge tone="neutral">AC</Badge>}
                    {m.driver.rules?.filter((k) => k !== "ac").map((k) => <Badge key={k} tone="neutral">{RIDE_PREFERENCE_LABEL[k]}</Badge>)}
                  </div>
                  {active && (
                    <ul className="flex animate-rise flex-col gap-1 text-xs text-muted">
                      {m.reasons.map((r) => (
                        <li key={r} className="flex items-center gap-1.5"><Icon name="check" size={14} className="text-success" />{r}</li>
                      ))}
                    </ul>
                  )}

                  {state ? (
                    <Badge tone={state === "ACCEPTED" ? "success" : "warning"} dot={state !== "ACCEPTED"}>{state === "ACCEPTED" ? "booked" : "requested · waiting for driver"}</Badge>
                  ) : (
                    <Button
                      className="self-stretch sm:self-start"
                      loading={requesting === m.rideId}
                      disabled={!!requesting}
                      onClick={(e) => {
                        e.stopPropagation();
                        request(m);
                      }}
                    >
                      Request a seat
                      <Icon name="arrowRight" size={16} />
                    </Button>
                  )}
                  {!showDay && (
                    <button
                      type="button"
                      disabled={!!regular[m.rideId]}
                      onClick={(e) => {
                        e.stopPropagation();
                        void askRegular(m);
                      }}
                      className="flex items-center gap-1.5 self-start text-xs font-extrabold text-muted underline-offset-2 hover:text-ink hover:underline disabled:no-underline"
                    >
                      <Icon name="repeat" size={14} /> {regular[m.rideId] === "sent" ? "Asked to ride regularly" : regular[m.rideId] === "busy" ? "Asking…" : "Ride with this driver every day"}
                    </button>
                  )}
                </article>
    );
  };

  const selectFromMap = (id: string) => {
    // A car or bike icon near the pickup: find the rides (needs the drop to know the direction).
    if (id.startsWith("around-")) {
      if (drop) void runSearch(pickup, drop);
      else setMsg({ tone: "ok", text: "Choose your drop, then press Find rides to see which of these cars go your way." });
      return;
    }
    if (!paths.has(id)) return;
    setSelected(id);
    document.getElementById(`ride-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(360px,460px)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <PageHeader title="Find a Ride" sub="Colleagues already driving your way. Best match first." />

        <form onSubmit={search} className="flex animate-rise flex-col overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-line">
          <div className="relative overflow-hidden bg-ink px-5 pb-5 pt-5 text-white sm:px-6">
            <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-lime/20 blur-3xl" />
            <p className="relative text-xs font-extrabold uppercase tracking-[3px] text-lime">Where are you going?</p>
            <p className="relative mt-1 text-sm text-[#B8C2D6]">Pick your pickup and drop. We find colleagues driving that way.</p>
          </div>

          <div className="flex flex-col gap-6 p-5 sm:p-6">
            <div className="flex flex-col gap-3">
              <p id="r-when" className="flex items-center gap-2 text-base font-extrabold"><Icon name="clock" size={16} /> When do you need a ride?</p>
              <div role="radiogroup" aria-labelledby="r-when" className="grid grid-cols-2 gap-2 rounded-2xl bg-surface p-1.5">
                {([
                  { k: "NOW", icon: "clock", t: "Now", s: "Leave in the next hour" },
                  { k: "LATER", icon: "calendar", t: "Later", s: "Pick a day and time" },
                ] as const).map((o) => {
                  const on = timing === o.k;
                  return (
                    <button key={o.k} type="button" role="radio" aria-checked={on} onClick={() => chooseTiming(o.k)} className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-all ${on ? "bg-ink text-white shadow-lift" : "text-ink hover:bg-white"}`}>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${on ? "bg-lime text-ink" : "bg-white"}`}><Icon name={o.icon} size={17} /></span>
                      <span className="min-w-0">
                        <span className="block text-base font-extrabold leading-tight">{o.t}</span>
                        <span className={`block truncate text-xs font-bold ${on ? "text-[#B8C2D6]" : "text-muted"}`}>{o.s}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {!isNow && (<>
              <label className="flex flex-col gap-1.5 text-sm font-bold" htmlFor="r-date">
                Date
                <span className="relative">
                  <Icon name="calendar" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                  <input id="r-date" type="date" required min={isoDay(0)} max={isoDay(RIDE_DAYS_AHEAD - 1)} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={`${pickField} w-full pl-10`} />
                </span>
              </label>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-bold">Pickup time</span>
                <div className="grid grid-cols-[1fr_1fr_1fr] gap-2">
                  <label className="sr-only" htmlFor="r-hour">Hour</label>
                  <select id="r-hour" value={hour} onChange={(e) => setHour(Number(e.target.value))} className={`${pickField} w-full min-w-0`}>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                  <label className="sr-only" htmlFor="r-min">Minutes</label>
                  <select id="r-min" value={minute} onChange={(e) => setMinute(e.target.value)} className={`${pickField} w-full min-w-0`}>
                    {["00", "15", "30", "45"].map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <label className="sr-only" htmlFor="r-half">AM or PM</label>
                  <select id="r-half" value={half} onChange={(e) => setHalf(e.target.value as "AM" | "PM")} className={`${pickField} w-full min-w-0`}>
                    <option value="AM">AM</option>
                    <option value="PM">PM</option>
                  </select>
                </div>
              </div>
              </>)}
              <p className="flex items-center gap-2 rounded-2xl bg-lime/25 px-3 py-2 text-sm font-bold"><Icon name={isNow ? "clock" : "calendar"} size={15} /> {whenText}</p>
            </div>
            <div className="relative flex flex-col gap-1 rounded-[22px] bg-surface p-3">
              <PlaceField label="Pickup" value={pickup} onChange={setPickup} offices={offices} marker="start" allowLocate />
              <div className="relative z-10 -my-2 flex justify-end pr-2">
                <button
                  type="button"
                  onClick={swap}
                  aria-label="Swap pickup and drop"
                  title="Swap"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-lime shadow-lift transition-transform duration-300 hover:scale-110"
                  style={{ transform: `rotate(${spin}deg)` }}
                >
                  <Icon name="swap" size={18} />
                </button>
              </div>
              <PlaceField label="Drop" value={drop} onChange={setDrop} offices={offices} marker="end" />
            </div>
            {pickup && !results && aroundList && aroundList.length > 0 && (
              <p className="-mt-3 flex items-center gap-2 rounded-2xl bg-lime/25 px-3 py-2 text-sm font-bold"><Icon name="car" size={14} /> {aroundText}. Add your drop to see which go your way.</p>
            )}

            <div className="flex flex-col gap-3">
              <p className="flex items-center gap-2 text-base font-extrabold"><Icon name="car" size={16} /> Your ride</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-bold">Seats</span>
                  <span className="flex h-12 items-center rounded-2xl bg-surface px-3 text-sm font-bold text-muted">1 seat for you</span>
                </div>
                <label className="flex flex-col gap-1.5 text-sm font-bold" htmlFor="r-vehicle">
                  Vehicle
                  <select id="r-vehicle" value={vehicleType} onChange={(e) => setVehicleType(e.target.value as "" | "CAR" | "BIKE")} className={`${pickField} w-full`}>
                    <option value="CAR">Car</option>
                    <option value="BIKE">Bike</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-col divide-y divide-line rounded-2xl bg-surface px-4 py-1">
                {features.womenOnly && <Toggle label="Women-only rides" hint="Only rides offered for women" checked={womenOnly} onChange={setWomenOnly} />}
                <Toggle label="Auto-rematch" hint="If a driver says no, ask the next best one for me" checked={autoRematch} onChange={setAutoRematch} />
              </div>
            </div>

            <Button type="submit" variant="lime" loading={busy} className="h-14 w-full text-base shadow-[0_10px_24px_rgba(140,190,40,.35)]">
              {!busy && <Icon name="search" size={18} />}
              {busy ? "Finding rides…" : "Find rides"}
            </Button>
          </div>
        </form>

        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        {busy && (
          <div className="flex flex-col gap-3" aria-hidden="true">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)}
          </div>
        )}

        {!busy && results && (
          <div className="flex flex-col gap-3">
            {results.length > 0 && (
              <p className="flex items-center gap-2 text-sm font-bold text-muted">
                <Icon name="sparkle" size={16} />
                {results.filter((m) => !m.nearby).length} {results.filter((m) => !m.nearby).length === 1 ? "ride matches" : "rides match"} · {isNow ? "leaving now" : fmtDay(`${day}T12:00:00+05:30`)}
              </p>
            )}
            {results.length === 0 && !ideasBusy && !ideas?.sameDay.length && !ideas?.nextDays.length && <EmptyState icon="search" title="No Rides Match Yet">Try another time or day, or join the waitlist below.</EmptyState>}
            <div className="flex animate-rise flex-col gap-3 rounded-[22px] border-[1.5px] border-dashed border-line-strong bg-white/70 p-4">
              <p className="flex items-center gap-2 font-extrabold"><Icon name="clock" size={18} /> {results.length ? "Nothing quite right?" : "Join the waitlist"}</p>
              <p className="text-sm text-muted">When a seat opens on this route and time (a cancellation or a new ride), you get it first.</p>
              <div className="rounded-2xl bg-surface px-4 py-1"><Toggle label="Send the seat request for me" hint="Off: just tell me" checked={autoAsk} onChange={setAutoAsk} /></div>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" loading={waiting === "busy"} disabled={waiting === "done"} onClick={joinWaitlist}>{waiting === "done" ? "On the waitlist" : "Join waitlist"}</Button>
                <Button variant="ghost" loading={alerting === "busy"} disabled={alerting === "done"} onClick={addAlert}><Icon name="bell" size={16} /> {alerting === "done" ? "Alert on" : "Alert me about new rides"}</Button>
              </div>
              <p className="text-xs text-muted">The alert covers this route every weekday at this time; it only tells you, it does not book.</p>
            </div>
            {results.filter((m) => !m.nearby).map((m, i) => card(m, i, i === 0, false))}
            {results.some((m) => m.nearby) && (
              <div className="mt-2 flex flex-col gap-1">
                <h2 className="flex items-center gap-2 font-extrabold"><Icon name="locate" size={18} /> Nearby Suggestions</h2>
                <p className="text-sm text-muted">These drivers pass close by or share part of your trip. Meet or leave the car at the marked spots on the map.</p>
              </div>
            )}
            {results.filter((m) => m.nearby).map((m, i) => card(m, i, false, false))}
            {ideasBusy && <Skeleton className="h-24" />}
            {ideas && ideas.sameDay.length > 0 && (
              <div className="mt-2 flex flex-col gap-1">
                <h2 className="flex items-center gap-2 font-extrabold"><Icon name="clock" size={18} /> Same Day, Other Times</h2>
                <p className="text-sm text-muted">Rides on {fmtDay(`${day}T12:00:00+05:30`)} outside your time window.</p>
              </div>
            )}
            {ideas?.sameDay.map((m, i) => card(m, i, false, false))}
            {ideas?.nextDays.map((d) => (
              <div key={d.date} className="flex flex-col gap-3">
                <div className="mt-2 flex flex-col gap-1">
                  <h2 className="flex items-center gap-2 font-extrabold"><Icon name="calendar" size={18} /> {fmtDay(`${d.date}T12:00:00+05:30`)}, around your time</h2>
                </div>
                {d.rides.map((m, i) => card(m, i, false, true))}
              </div>
            ))}
            {results.length > 0 && results.length < 3 && (vehicleType !== "CAR" || womenOnly) && (
              <Button variant="ghost" className="self-start" onClick={() => { setVehicleType(""); setWomenOnly(false); }}>Clear filters, then press Find rides</Button>
            )}
          </div>
        )}
      </div>

      <div className="order-first lg:order-none">
        <div className="lg:sticky lg:top-[84px]">
          <MapView routes={routes} markers={markers} circles={circles} focusId={selected} onSelect={selectFromMap} onMarkerMove={movePin} gesture="greedy" className="h-64 sm:h-80 lg:h-[calc(100vh-108px)]">
            {results && results.length > 0 && (
              <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">Tap a route to see that ride</span>
            )}
            {!results && pickup && (
              <span className="flex items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur" role="status">
                <Icon name="car" size={14} /> {aroundText}
              </span>
            )}
            {!results && !pickup && !drop && offices.length > 0 && (
              <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">Your company offices</span>
            )}
          </MapView>
        </div>
      </div>
    </section>
  );
}

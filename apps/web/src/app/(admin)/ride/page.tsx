"use client";

import { useMemo, useState } from "react";
import type { Place, RideMatch } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtDay, fmtTime, isoDay, nextWorkday } from "@/lib/format";
import { toPath } from "@/lib/use-now";
import { Avatar, Badge, Button, EmptyState, Notice, PageHeader, Ring, Skeleton, Stepper, Toggle } from "@/components/ui";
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
  const at = to24(hour, minute, half);
  const from = shift(at, -30);
  const to = shift(at, 30);
  const [seats, setSeats] = useState(1);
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
      const w = await api<{ status: string }>("POST", "/me/waitlist", { pickup, drop, date, fromTime: from, toTime: to, seats, vehicleType: vehicleType || undefined, womenOnly, autoRequest: autoAsk });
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
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [spin, setSpin] = useState(0);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setWaiting("idle");
    if (!pickup || !drop) return setMsg({ tone: "error", text: "Choose both pickup and drop." });
    setBusy(true);
    setMsg(undefined);
    setSelected(null);
    try {
      const r = await api<RideMatch[]>("POST", "/rides/search", { pickup, drop, date, fromTime: from, toTime: to, seats, vehicleType: vehicleType || undefined, womenOnly });
      setResults(r);
      setSelected(r[0]?.rideId ?? null);
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof RequestError ? err.message : "Search failed." });
    } finally {
      setBusy(false);
    }
  }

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

  const paths = useMemo(() => new Map((results ?? []).map((m) => [m.rideId, toPath(m.route)])), [results]);
  const activeId = hovered ?? selected;

  const routes: MapRoute[] = (results ?? []).map((m) => ({ id: m.rideId, path: paths.get(m.rideId) ?? [], active: m.rideId === activeId }));
  const markers: MapMarker[] = [];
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
  };

  const selectFromMap = (id: string) => {
    if (!paths.has(id)) return;
    setSelected(id);
    document.getElementById(`ride-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(360px,460px)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <PageHeader title="Find a ride" sub="Colleagues already driving your way. Best match first." />

        <form onSubmit={search} className="flex animate-rise flex-col overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-line">
          <div className="relative overflow-hidden bg-ink px-5 pb-5 pt-5 text-white sm:px-6">
            <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-lime/20 blur-3xl" />
            <p className="relative text-xs font-extrabold uppercase tracking-[3px] text-lime">Where are you going?</p>
            <p className="relative mt-1 text-sm text-[#B8C2D6]">Pick your pickup and drop. We find colleagues driving that way.</p>
          </div>

          <div className="flex flex-col gap-6 p-5 sm:p-6">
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

            <div className="flex flex-col gap-3">
              <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[2px] text-muted"><Icon name="clock" size={14} /> When</p>
              <label className="flex flex-col gap-1.5 text-sm font-bold" htmlFor="r-date">
                Date
                <span className="relative">
                  <Icon name="calendar" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                  <input id="r-date" type="date" required min={isoDay(0)} max={isoDay(60)} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={`${pickField} w-full pl-10`} />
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
              <p className="flex items-center gap-2 rounded-2xl bg-lime/25 px-3 py-2 text-xs font-bold"><Icon name="calendar" size={14} /> {fmtDay(date)} · around {hour}:{minute} {half}, give or take 30 minutes</p>
            </div>

            <div className="flex flex-col gap-3">
              <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[2px] text-muted"><Icon name="car" size={14} /> Your ride</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-bold">Seats</span>
                  <Stepper label="Seats" value={seats} onChange={setSeats} min={1} max={3} />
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
                {results.length} {results.length === 1 ? "ride matches" : "rides match"} · {fmtDay(`${date}T12:00:00+05:30`)}
              </p>
            )}
            {results.length === 0 && <EmptyState icon="search" title="No rides match yet">Try a wider time window or another day, or join the waitlist below.</EmptyState>}
            <div className="flex animate-rise flex-col gap-3 rounded-[22px] border-[1.5px] border-dashed border-line-strong bg-white/70 p-4">
              <p className="flex items-center gap-2 font-extrabold"><Icon name="clock" size={18} /> {results.length ? "Nothing quite right?" : "Join the waitlist"}</p>
              <p className="text-sm text-muted">When a seat opens on this route and time (a cancellation or a new ride), you get it first.</p>
              <div className="rounded-2xl bg-surface px-4 py-1"><Toggle label="Send the seat request for me" hint="Off: just tell me" checked={autoAsk} onChange={setAutoAsk} /></div>
              <Button variant="ghost" className="self-start" loading={waiting === "busy"} disabled={waiting === "done"} onClick={joinWaitlist}>{waiting === "done" ? "On the waitlist" : "Join waitlist"}</Button>
            </div>
            {results.map((m, i) => {
              const state = requested[m.rideId] ?? m.requestStatus ?? undefined;
              const active = m.rideId === activeId;
              return (
                <article
                  key={m.rideId}
                  id={`ride-${m.rideId}`}
                  onMouseEnter={() => setHovered(m.rideId)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => setSelected(m.rideId)}
                  style={{ animationDelay: `${i * 60}ms` }}
                  className={`flex animate-rise cursor-pointer flex-col gap-4 rounded-[22px] border-2 bg-white p-4 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift ${active ? "border-ink" : "border-transparent"}`}
                >
                  <div className="flex items-center gap-3">
                    <Avatar name={m.driver.name} size={56} photoUrl={m.driver.photoUrl} />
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
                    <Ring value={m.score / 100} tone={i === 0 ? "lime" : "ink"}>
                      <span className="text-sm font-extrabold">{m.score}<span className="text-[10px]">%</span></span>
                    </Ring>
                  </div>

                  <ol className="relative flex flex-col gap-2.5 pl-6 text-sm">
                    <span aria-hidden="true" className="absolute bottom-2 left-[6px] top-2 border-l-2 border-dotted border-line-strong" />
                    <li className="relative">
                      <span className="absolute -left-6 top-0.5"><StartDot /></span>
                      <span className="font-extrabold">Pickup ~{fmtTime(m.pickupEta)}</span>
                      <span className="text-muted"> · {m.pickupDistanceMeters < 50 ? "right on the route" : `${Math.round(m.pickupDistanceMeters / 10) * 10} m from the route`}</span>
                    </li>
                    <li className="relative">
                      <span className="absolute -left-6 top-0.5"><EndSquare /></span>
                      <span className="font-extrabold">Drop ~{fmtTime(m.dropEta)}</span>
                      <span className="text-muted"> · {m.dropDistanceMeters < 50 ? "at your stop" : `${Math.round(m.dropDistanceMeters / 10) * 10} m walk`}</span>
                    </li>
                  </ol>

                  <div className="flex flex-wrap gap-1.5">
                    {i === 0 && <Badge tone="lime">best match</Badge>}
                    {m.womenOnly && <Badge tone="warning">women-only</Badge>}
                    <Badge tone="neutral">{m.seatsLeft} {m.seatsLeft === 1 ? "seat" : "seats"} left</Badge>
                    <Badge tone="neutral">leaves {fmtTime(m.departAt)}</Badge>
                    {m.vehicle.hasAc && <Badge tone="neutral">AC</Badge>}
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
                      Request {seats === 1 ? "a seat" : `${seats} seats`}
                      <Icon name="arrowRight" size={16} />
                    </Button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div className="order-first lg:order-none">
        <div className="lg:sticky lg:top-[84px]">
          <MapView routes={routes} markers={markers} focusId={selected} onSelect={selectFromMap} onMarkerMove={movePin} gesture="greedy" className="h-64 sm:h-80 lg:h-[calc(100vh-108px)]">
            {results && results.length > 0 && (
              <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">Tap a route to see that ride</span>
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

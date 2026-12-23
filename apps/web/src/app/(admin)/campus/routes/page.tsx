"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Avatar, Badge, Button, Card, Input, Notice, Select, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PlaceSearch } from "@/components/place-search";
import { Plate } from "@/components/trip-bits";
import { Bar, CampusGate, CampusHero, CampusModal, PillTabs, Problems, RouteMap, routeColor, useCampusRoles, useRunner, type CampusBus, type CampusRoute, type CampusStaff, type CampusStop } from "@/components/campus-bits";

const emptyStop = { name: "", landmark: "", coords: "", pickupTime: "", dropTime: "", monthlyFee: "" };
type StopForm = typeof emptyStop;
const parseCoords = (s: string) => {
  const m = s.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
};
const stopBody = (f: StopForm, c: { lat: number; lng: number }) => ({ name: f.name, landmark: f.landmark || null, ...c, pickupTime: f.pickupTime, dropTime: f.dropTime, monthlyFee: f.monthlyFee ? Number(f.monthlyFee) : null });

/** W-04 Routes & stops and W-05 Duty roster, like the prototype: route list, map, morning/afternoon stop timeline, crew. */
export default function CampusRoutesPage() {
  const { org } = useSession();
  const { transport } = useCampusRoles();
  const [routes, setRoutes] = useState<CampusRoute[]>();
  const [buses, setBuses] = useState<CampusBus[]>([]);
  const [staff, setStaff] = useState<CampusStaff[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [leg, setLeg] = useState<"MORNING" | "AFTERNOON">("MORNING");
  const [newRoute, setNewRoute] = useState("");
  const [stop, setStop] = useState<StopForm>(emptyStop);
  const [stopOpen, setStopOpen] = useState(false);
  const [editingStop, setEditingStop] = useState<string | null>(null);
  const [crewEdit, setCrewEdit] = useState<{ routeId: string; busId: string; driverId: string; attendantId: string } | null>(null);

  const load = useCallback(
    () =>
      Promise.all([
        api<CampusRoute[]>("GET", "/admin/campus/routes"),
        transport ? api<CampusBus[]>("GET", "/admin/campus/buses") : Promise.resolve([] as CampusBus[]),
        transport ? api<CampusStaff[]>("GET", "/admin/campus/staff") : Promise.resolve([] as CampusStaff[]),
      ]).then(([r, b, s]) => {
        setRoutes(r);
        setBuses(b);
        setStaff(s);
        setSelected((cur) => (cur && r.some((x) => x.id === cur) ? cur : r[0]?.id ?? null));
      }),
    [transport],
  );
  const { busy, msg, setMsg, fields, run } = useRunner(load);
  useEffect(() => {
    if (org) load().catch(() => setMsg({ tone: "error", text: "Could not load routes." }));
  }, [org, load, setMsg]);

  const index = routes?.findIndex((r) => r.id === selected) ?? -1;
  const route = index >= 0 && routes ? routes[index] : null;
  const color = routeColor(index);
  const crew = route && crewEdit?.routeId === route.id ? crewEdit : { routeId: route?.id ?? "", busId: route?.bus?.id ?? "", driverId: route?.driver?.id ?? "", attendantId: route?.attendant?.id ?? "" };
  const stops: CampusStop[] = route ? (leg === "MORNING" ? route.stops : [...route.stops].reverse()) : [];
  const free = (kind: "DRIVER" | "ATTENDANT") => staff.filter((s) => s.kind === kind && s.active);

  function choose(id: string) {
    setSelected(id);
    setCrewEdit(null);
    setEditingStop(null);
    setStopOpen(false);
    setStop(emptyStop);
  }

  async function saveStop(e: React.FormEvent) {
    e.preventDefault();
    if (!route) return;
    const c = parseCoords(stop.coords);
    if (!c) {
      setMsg({ tone: "error", text: "Pick the stop on the map search, or paste coordinates like 26.9124, 75.7873." });
      return;
    }
    const ok = await run(
      () => (editingStop ? api("PATCH", `/admin/campus/stops/${editingStop}`, stopBody(stop, c)) : api("POST", `/admin/campus/routes/${route.id}/stops`, stopBody(stop, c))),
      editingStop ? "Stop saved. Parents of this stop hear about new times once you are live." : "Stop added at the end of the morning run.",
    );
    if (ok) {
      setStop(emptyStop);
      setEditingStop(null);
      setStopOpen(false);
    }
  }

  function move(i: number, dir: -1 | 1) {
    if (!route) return;
    const ids = route.stops.map((s) => s.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    void run(() => api("PUT", `/admin/campus/routes/${route.id}/stop-order`, { stopIds: ids }), "Stop order saved.");
  }

  return (
    <CampusGate>
      <section className="flex max-w-7xl flex-col gap-6">
        <CampusHero title="Routes & stops" />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
        {!routes ? (
          <Skeleton className="h-[480px]" />
        ) : (
          <div className="grid gap-6 2xl:grid-cols-[300px_minmax(0,1fr)]">
            {/* Route list */}
            <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-1">
              <span className="px-1 text-xs font-extrabold uppercase tracking-[1.5px] text-muted sm:col-span-2 xl:col-span-3 2xl:col-span-1">{routes.length} {routes.length === 1 ? "route" : "routes"}</span>
              {routes.map((r, i) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => choose(r.id)}
                  aria-pressed={r.id === selected}
                  style={{ animationDelay: `${i * 40}ms` }}
                  className={`flex animate-rise flex-col gap-2 rounded-[20px] p-4 text-left shadow-soft transition-all ${r.id === selected ? "bg-ink text-white" : "bg-white ring-1 ring-line/70 hover:-translate-y-0.5"}`}
                >
                  <span className="flex items-center gap-2">
                    <span className="h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-white" style={{ background: routeColor(i) }} />
                    <span className="flex-1 font-extrabold">{r.name}</span>
                    {r.ready ? <Badge tone="success">Ready</Badge> : <Badge tone="warning">Cannot run</Badge>}
                  </span>
                  <span className={`text-xs font-semibold ${r.id === selected ? "text-[#B8C2D6]" : "text-muted"}`}>
                    {r.stops.length} stops · {r.bus ? r.bus.number : "no bus"}
                  </span>
                  <span className={r.id === selected ? "[&_.bg-surface-2]:bg-white/15" : ""}>
                    <Bar value={r.students} max={r.seats ?? 0} color={routeColor(i)} label={`${r.students} students`} />
                  </span>
                </button>
              ))}
              {routes.length === 0 && <p className="rounded-[20px] bg-white p-4 text-sm text-muted ring-1 ring-line/70">No routes yet. Create the first one below.</p>}
              {transport && (
                <form
                  className="flex flex-col gap-2 rounded-[20px] border-2 border-dashed border-line-strong p-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await run(() => api("POST", "/admin/campus/routes", { name: newRoute }), `${newRoute} created.`)) setNewRoute("");
                  }}
                >
                  <Input id="r-new" label="New route" placeholder="Route 9 Mansarovar" required value={newRoute} onChange={(e) => setNewRoute(e.target.value)} error={fields.name} />
                  <Button type="submit" variant="soft" disabled={busy}><Icon name="plus" size={16} />Create route</Button>
                </form>
              )}
            </div>

            {/* Selected route */}
            {route ? (
              <div className="flex min-w-0 flex-col gap-6">
                <Card
                  title={<><span className="h-3 w-3 rounded-full" style={{ background: color }} />{route.name}</>}
                  sub={`${route.stops.length} stops · ${route.students}${route.seats ? ` of ${route.seats}` : ""} seats taken`}
                  icon="route"
                  tone="lime"
                  aside={transport && route.students === 0 ? <button type="button" className="text-sm font-extrabold text-[#fca5a5] underline" disabled={busy} onClick={() => confirm(`Delete ${route.name} and its stops?`) && run(() => api("DELETE", `/admin/campus/routes/${route.id}`), "Route deleted.")}>Delete route</button> : undefined}
                >
                  <div className="flex flex-col gap-4">
                    <RouteMap routes={[{ id: route.id, name: route.name, color, stops: route.stops.map((s) => ({ ...s, time: leg === "MORNING" ? s.pickupTime : s.dropTime })) }]} selectedId={route.id} height={260} />
                    <div className="grid gap-3 md:grid-cols-3">
                      <CrewCard label="Bus" name={route.bus ? route.bus.number : null} detail={route.bus ? <Plate plate={route.bus.plateNumber} /> : "Not assigned"} icon="car" />
                      <CrewCard label="Driver" name={route.driver?.name ?? null} detail={route.driver?.phone ?? "Not assigned"} />
                      <CrewCard label="Attendant" name={route.attendant?.name ?? null} detail={route.attendant?.phone ?? "Not assigned"} />
                    </div>
                    <Problems items={route.problems} />
                    {transport && (
                      <form
                        className="grid gap-3 rounded-2xl bg-surface-2 p-4 sm:grid-cols-3"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (await run(() => api("PUT", `/admin/campus/routes/${route.id}/crew`, { busId: crew.busId || null, driverId: crew.driverId || null, attendantId: crew.attendantId || null }), "Crew saved. Parents of this route are told once you are live.")) setCrewEdit(null);
                        }}
                      >
                        <Select id="c-bus" label="Bus" value={crew.busId} onChange={(e) => setCrewEdit({ ...crew, busId: e.target.value })}>
                          <option value="">No bus</option>
                          {buses.map((b) => <option key={b.id} value={b.id}>{b.number} · {b.seats} seats{b.problems.length ? " (blocked)" : ""}</option>)}
                        </Select>
                        <Select id="c-driver" label="Driver" value={crew.driverId} onChange={(e) => setCrewEdit({ ...crew, driverId: e.target.value })}>
                          <option value="">No driver</option>
                          {free("DRIVER").map((s) => <option key={s.id} value={s.id}>{s.name}{s.problems.length ? " (blocked)" : ""}</option>)}
                        </Select>
                        <Select id="c-att" label="Attendant" value={crew.attendantId} onChange={(e) => setCrewEdit({ ...crew, attendantId: e.target.value })}>
                          <option value="">No attendant</option>
                          {free("ATTENDANT").map((s) => <option key={s.id} value={s.id}>{s.name}{s.problems.length ? " (blocked)" : ""}</option>)}
                        </Select>
                        <Button type="submit" className="justify-self-start sm:col-span-3" loading={busy}>Save crew</Button>
                      </form>
                    )}
                  </div>
                </Card>

                <Card
                  title="Stops"
                  icon="locate"
                  tone="blue"
                  sub={leg === "MORNING" ? "Morning pickup: first stop to school" : "Afternoon drop: school to the last stop (reverse order)"}
                  aside={<span className="rounded-2xl bg-white p-1"><PillTabs label="Run" value={leg} onChange={setLeg} options={[{ value: "MORNING", label: "Morning" }, { value: "AFTERNOON", label: "Afternoon" }]} /></span>}
                >
                  {stops.length === 0 ? (
                    <p className="text-sm text-muted">No stops yet.{transport && " Add the first stop below."}</p>
                  ) : (
                    <ol className="relative flex flex-col">
                      <span aria-hidden="true" className="absolute bottom-6 left-[19px] top-6 w-1 rounded-full" style={{ background: `${color}55` }} />
                      {stops.map((s, i) => (
                        <li key={s.id} className="relative flex items-center gap-4 py-2.5">
                          <span className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-4 bg-white text-sm font-extrabold" style={{ borderColor: color }}>{i + 1}</span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="font-extrabold">{s.name}</span>
                            <span className="text-xs text-muted">{s.landmark ?? "No landmark"}{s.monthlyFee !== null ? ` · ₹${s.monthlyFee}/month` : ""}</span>
                          </span>
                          <Badge tone={s.students ? "info" : "neutral"}><Icon name="users" size={13} />{s.students}</Badge>
                          <span className="w-16 text-right text-xl font-extrabold tabular-nums">{leg === "MORNING" ? s.pickupTime : s.dropTime}</span>
                          {transport && leg === "MORNING" && (
                            <span className="flex shrink-0 gap-1">
                              <Button variant="soft" className="h-9 w-9 px-0" aria-label={`Move ${s.name} earlier`} disabled={busy || i === 0} onClick={() => move(i, -1)}>↑</Button>
                              <Button variant="soft" className="h-9 w-9 px-0" aria-label={`Move ${s.name} later`} disabled={busy || i === stops.length - 1} onClick={() => move(i, 1)}>↓</Button>
                              <Button variant="soft" className="h-9 w-9 px-0" aria-label={`Edit ${s.name}`} onClick={() => { setEditingStop(s.id); setStopOpen(true); setStop({ name: s.name, landmark: s.landmark ?? "", coords: `${s.lat}, ${s.lng}`, pickupTime: s.pickupTime, dropTime: s.dropTime, monthlyFee: s.monthlyFee === null ? "" : String(s.monthlyFee) }); }}><Icon name="pencil" size={15} /></Button>
                              {s.students === 0 && <Button variant="soft" className="h-9 w-9 px-0" aria-label={`Delete ${s.name}`} disabled={busy} onClick={() => confirm(`Delete ${s.name}?`) && run(() => api("DELETE", `/admin/campus/stops/${s.id}`), "Stop deleted.")}><Icon name="x" size={15} /></Button>}
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}

                  {transport && !stopOpen && (
                    <Button variant="ghost" className="mt-3" onClick={() => { setEditingStop(null); setStop(emptyStop); setStopOpen(true); }}><Icon name="plus" size={16} />Add a stop</Button>
                  )}
                  {transport && stopOpen && (
                    <CampusModal title={editingStop ? "Edit stop" : "Add a stop"} subtitle={`Update stops for ${route.name}.`} onClose={() => { setEditingStop(null); setStop(emptyStop); setStopOpen(false); }}>
                    <form onSubmit={saveStop} className="grid gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <PlaceSearch key={editingStop ?? "new"} label="Find the stop" placeholder="e.g. Amrapali Circle, Vaishali Nagar" onPick={(p) => setStop({ ...stop, name: stop.name || p.label, coords: `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}` })} />
                      </div>
                      <Input id="st-name" label="Stop name" required value={stop.name} onChange={(e) => setStop({ ...stop, name: e.target.value })} error={fields.name} />
                      <Input id="st-landmark" label="Landmark (optional)" value={stop.landmark} onChange={(e) => setStop({ ...stop, landmark: e.target.value })} />
                      <Input id="st-coords" label="Map point" placeholder="26.9124, 75.7873" required value={stop.coords} onChange={(e) => setStop({ ...stop, coords: e.target.value })} error={fields.lat ?? fields.lng} />
                      <Input id="st-fee" label="Monthly fee in ₹ (optional)" type="number" min={0} value={stop.monthlyFee} onChange={(e) => setStop({ ...stop, monthlyFee: e.target.value })} error={fields.monthlyFee} />
                      <Input id="st-pick" label="Morning pickup" type="time" required value={stop.pickupTime} onChange={(e) => setStop({ ...stop, pickupTime: e.target.value })} error={fields.pickupTime} />
                      <Input id="st-drop" label="Afternoon drop" type="time" required value={stop.dropTime} onChange={(e) => setStop({ ...stop, dropTime: e.target.value })} error={fields.dropTime} />
                      <div className="flex gap-2 sm:col-span-2">
                        <Button type="submit" loading={busy}>{editingStop ? "Save stop" : "Add stop"}</Button>
                        <Button type="button" variant="ghost" onClick={() => { setEditingStop(null); setStop(emptyStop); setStopOpen(false); }}>Cancel</Button>
                      </div>
                    </form>
                    </CampusModal>
                  )}
                </Card>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-[24px] bg-white p-10 text-sm text-muted ring-1 ring-line/70">Create a route to start.</div>
            )}
          </div>
        )}
      </section>
    </CampusGate>
  );
}

function CrewCard({ label, name, detail, icon }: { label: string; name: string | null; detail: React.ReactNode; icon?: "car" }) {
  return (
    <div className={`flex items-center gap-3 rounded-2xl p-3 ${name ? "bg-surface-2" : "border-2 border-dashed border-line-strong"}`}>
      {icon ? (
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${name ? "bg-lime text-ink" : "bg-surface-2 text-muted"}`}><Icon name="car" size={20} /></span>
      ) : name ? (
        <Avatar name={name} tone={label === "Driver" ? "ink" : "orange"} size={44} />
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted"><Icon name="user" size={20} /></span>
      )}
      <span className="flex min-w-0 flex-col">
        <span className="text-xs font-extrabold uppercase tracking-[1.2px] text-muted">{label}</span>
        <span className="truncate font-extrabold">{name ?? "—"}</span>
        <span className="truncate text-xs text-muted">{detail}</span>
      </span>
    </div>
  );
}

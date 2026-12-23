"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Button, Card, Input, Notice, PageHeader, Select, Skeleton } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";

type Tab = "overview" | "routes" | "fleet" | "bookings";
type Overview = { routes: number; vehicles: { ready: number; total: number }; bookingsToday: number; capacity: number; activeEmployees: number };
type Vehicle = { id: string; name: string; plateNumber: string; type: string; capacity: number; vendor: string | null; driverName: string | null; driverPhone: string | null; status: "READY" | "MAINTENANCE" | "INACTIVE"; _count?: { routes: number } };
type Route = { id: string; name: string; shift: "MORNING" | "EVENING" | "FLEX"; origin: string; destination: string; startTime: string; endTime: string; capacity: number; active: boolean; vehicle: Vehicle | null; stops: { id: string; name: string; sequence: number; pickupTime: string }[]; _count: { bookings: number } };
type Booking = { id: string; travelDate: string; status: string; route: Route; membership: { user: { name: string; email: string } } };

const statCards: { key: keyof Overview; label: string; icon: IconName; tone: "lime" | "blue" | "violet" | "orange" }[] = [
  { key: "routes", label: "Active routes", icon: "route", tone: "lime" },
  { key: "bookingsToday", label: "Seats booked today", icon: "users", tone: "blue" },
  { key: "capacity", label: "Daily seat capacity", icon: "ticket", tone: "violet" },
  { key: "activeEmployees", label: "Active employees", icon: "user", tone: "orange" },
];

export default function EnterprisePage() {
  const { org } = useSession();
  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<Overview>();
  const [routes, setRoutes] = useState<Route[]>([]);
  const [fleet, setFleet] = useState<Vehicle[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [showVehicle, setShowVehicle] = useState(false);
  const [showRoute, setShowRoute] = useState(false);

  const load = useCallback(async () => {
    const [o, r, f, b] = await Promise.all([
      api<Overview>("GET", "/admin/enterprise/overview"),
      api<Route[]>("GET", "/admin/enterprise/routes"),
      api<Vehicle[]>("GET", "/admin/enterprise/fleet"),
      api<Booking[]>("GET", "/admin/enterprise/bookings"),
    ]);
    setOverview(o); setRoutes(r); setFleet(f); setBookings(b);
  }, []);
  useEffect(() => { if (org) load().catch(() => setError("Could not load Enterprise operations. Check that the Enterprise licence and API are active.")); }, [org, load]);

  const reload = async () => { setBusy(true); setError(undefined); try { await load(); } catch { setError("The latest change could not be loaded."); } finally { setBusy(false); } };
  const maintenance = fleet.filter((v) => v.status === "MAINTENANCE");

  return (
    <section className="flex max-w-7xl flex-col gap-6">
      <PageHeader title="Enterprise transport control" sub="Plan employee shuttles, keep the fleet ready, and see seat demand in one calm workspace." action={<Badge tone="lime" dot>Enterprise active</Badge>} />
      {error && <Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice>}
      <div className="flex flex-wrap gap-2 rounded-2xl bg-white p-2 shadow-soft ring-1 ring-line/70">
        {(["overview", "routes", "fleet", "bookings"] as Tab[]).map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={`rounded-xl px-4 py-2.5 text-sm font-extrabold ${tab === item ? "bg-ink text-white" : "text-muted hover:bg-surface-2 hover:text-ink"}`}>{item === "overview" ? "Overview" : item === "routes" ? "Routes & stops" : item === "fleet" ? "Fleet" : "Bookings"}</button>)}
        <span className="ml-auto hidden items-center gap-2 px-3 text-xs font-bold text-muted sm:flex"><Icon name="shield" size={15} /> Licence-gated operations</span>
      </div>

      {tab === "overview" && <OverviewTab overview={overview} routes={routes} fleet={fleet} maintenance={maintenance} />}
      {tab === "routes" && <RoutesTab routes={routes} fleet={fleet} show={showRoute} setShow={setShowRoute} reload={reload} busy={busy} />}
      {tab === "fleet" && <FleetTab fleet={fleet} show={showVehicle} setShow={setShowVehicle} reload={reload} busy={busy} />}
      {tab === "bookings" && <BookingsTab bookings={bookings} routes={routes} reload={reload} busy={busy} />}
    </section>
  );
}

function OverviewTab({ overview, routes, fleet, maintenance }: { overview?: Overview; routes: Route[]; fleet: Vehicle[]; maintenance: Vehicle[] }) {
  return <>
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{statCards.map((s) => <Stat key={s.key} label={s.label} icon={s.icon} tone={s.tone} value={overview?.[s.key] as number | undefined} />)}</div>
    <div className="grid gap-6 xl:grid-cols-[1.35fr_.65fr]">
      <Card title="Today at a glance" sub="The decisions an operations lead needs first." icon="sparkle" tone="lime">
        {!overview ? <Skeleton className="h-28" /> : <div className="grid gap-3 sm:grid-cols-3"><Mini label="Fleet ready" value={`${overview.vehicles.ready}/${overview.vehicles.total}`} note={maintenance.length ? `${maintenance.length} in maintenance` : "No vehicles down"} tone={maintenance.length ? "warning" : "success"} /><Mini label="Seat utilisation" value={overview.capacity ? `${Math.round((overview.bookingsToday / overview.capacity) * 100)}%` : "0%"} note={`${overview.bookingsToday} of ${overview.capacity} seats`} tone="info" /><Mini label="Service posture" value={routes.length ? "Running" : "Set up"} note={routes.length ? "Routes are ready to operate" : "Create the first route"} tone={routes.length ? "success" : "warning"} /></div>}
      </Card>
      <Card title="Needs attention" sub="Only actionable items." icon="alert" tone="orange">
        {maintenance.length ? <ul className="flex flex-col gap-3">{maintenance.map((v) => <li key={v.id} className="flex items-center gap-3 text-sm"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-warning-bg text-warning"><Icon name="car" size={17} /></span><span className="min-w-0 flex-1"><b className="block truncate">{v.name}</b><span className="text-muted">Maintenance status</span></span><Badge tone="warning">Review</Badge></li>)}</ul> : <p className="flex items-center gap-2 text-sm font-semibold text-muted"><Icon name="check" size={18} className="text-success" /> Fleet is ready for today.</p>}
      </Card>
    </div>
    <Card title="Active routes" sub="Seat demand and assigned vehicles." icon="route" tone="blue">
      {routes.length ? <div className="grid gap-3 md:grid-cols-2">{routes.slice(0, 6).map((r) => <div key={r.id} className="rounded-2xl border border-line bg-surface p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-extrabold">{r.name}</p><p className="mt-1 text-sm text-muted">{r.origin} to {r.destination}</p></div><Badge tone={r.active ? "success" : "neutral"}>{r.shift}</Badge></div><div className="mt-4 flex items-center justify-between text-sm font-bold"><span>{r.startTime} - {r.endTime}</span><span className="text-muted">{r._count.bookings}/{r.capacity} seats</span></div></div>)}</div> : <p className="text-sm text-muted">No routes yet. Add one from Routes & stops.</p>}
    </Card>
  </>;
}

function Stat({ label, value, icon, tone }: { label: string; value?: number; icon: IconName; tone: "lime" | "blue" | "violet" | "orange" }) { return <div className="rounded-[22px] bg-white p-4 shadow-soft ring-1 ring-line/70"><span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone === "lime" ? "bg-lime text-ink" : tone === "blue" ? "bg-[#DCE6FF] text-[#1E3A8A]" : tone === "violet" ? "bg-[#EDE9FE] text-[#5B21B6]" : "bg-[#FFEDD5] text-[#9A3412]"}`}><Icon name={icon} size={18} /></span><p className="mt-4 text-2xl font-extrabold">{value ?? "-"}</p><p className="mt-1 text-sm font-semibold text-muted">{label}</p></div>; }
function Mini({ label, value, note, tone }: { label: string; value: string; note: string; tone: "success" | "warning" | "info" }) { return <div className="rounded-2xl bg-surface p-4"><p className="text-xs font-extrabold uppercase tracking-wider text-muted">{label}</p><p className="mt-2 text-2xl font-extrabold">{value}</p><p className={`mt-1 text-xs font-bold ${tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-sky"}`}>{note}</p></div>; }

function RoutesTab({ routes, fleet, show, setShow, reload, busy }: { routes: Route[]; fleet: Vehicle[]; show: boolean; setShow: (v: boolean) => void; reload: () => Promise<void>; busy: boolean }) {
  return <div className="flex flex-col gap-6"><PageHeader title="Routes and stops" sub="Keep each employee shuttle understandable: route, shift, vehicle and pickup sequence." action={<Button variant="lime" onClick={() => setShow(!show)}><Icon name="plus" size={17} />Add route</Button>} />{show && <RouteForm fleet={fleet} onDone={() => { setShow(false); return reload(); }} />}{routes.length ? <div className="grid gap-4 lg:grid-cols-2">{routes.map((r) => <Card key={r.id} title={r.name} sub={`${r.origin} to ${r.destination}`} icon="route" tone="blue" aside={<Badge tone={r.active ? "success" : "neutral"}>{r.shift}</Badge>}><div className="flex items-center justify-between text-sm font-bold"><span>{r.startTime} - {r.endTime}</span><span className="text-muted">{r._count.bookings}/{r.capacity} seats</span></div><div className="mt-4 flex flex-wrap gap-2">{r.stops.map((s) => <span key={s.id} className="rounded-xl bg-surface-2 px-3 py-2 text-xs font-bold">{s.pickupTime} · {s.name}</span>)}</div><p className="mt-4 text-xs font-bold text-muted">{r.vehicle ? `${r.vehicle.name} · ${r.vehicle.plateNumber}` : "No vehicle assigned"}</p></Card>)}</div> : <Empty title="No routes yet" sub="Create one route for each employee shuttle or shift." />}</div>;
}

function RouteForm({ fleet, onDone }: { fleet: Vehicle[]; onDone: () => Promise<void> }) { const [form, setForm] = useState({ name: "", shift: "MORNING", origin: "", destination: "", startTime: "07:30", endTime: "08:30", capacity: "12", vehicleId: "" }); const [error, setError] = useState<string>(); const save = async () => { try { await api("POST", "/admin/enterprise/routes", { ...form, capacity: Number(form.capacity), vehicleId: form.vehicleId || null, active: true }); await onDone(); } catch { setError("Enter the route details and try again."); } }; return <Card title="Add a route" sub="Use a simple name people can recognise." icon="plus" tone="lime"><div className="grid gap-4 md:grid-cols-2"><Input label="Route name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Noida to HQ" /><Select label="Shift" value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value })}><option value="MORNING">Morning</option><option value="EVENING">Evening</option><option value="FLEX">Flexible</option></Select><Input label="Origin" value={form.origin} onChange={(e) => setForm({ ...form, origin: e.target.value })} placeholder="Sector 62 Metro" /><Input label="Destination" value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} placeholder="Northstar HQ" /><Input label="Start time" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} /><Input label="End time" type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} /><Input label="Seat capacity" type="number" min="1" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /><Select label="Assigned vehicle" value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}><option value="">Assign later</option>{fleet.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.plateNumber}</option>)}</Select></div>{error && <p className="mt-3 text-sm font-bold text-danger">{error}</p>}<Button className="mt-5" onClick={save}>Create route</Button></Card>; }

function FleetTab({ fleet, show, setShow, reload, busy }: { fleet: Vehicle[]; show: boolean; setShow: (v: boolean) => void; reload: () => Promise<void>; busy: boolean }) { return <div className="flex flex-col gap-6"><PageHeader title="Fleet readiness" sub="See every company shuttle, its accountable driver, and whether it can run." action={<Button variant="lime" onClick={() => setShow(!show)}><Icon name="plus" size={17} />Add vehicle</Button>} />{show && <VehicleForm onDone={() => { setShow(false); return reload(); }} />}{fleet.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{fleet.map((v) => <Card key={v.id} title={v.name} sub={`${v.type} · ${v.capacity} seats`} icon="car" tone={v.status === "READY" ? "lime" : "orange"} aside={<Badge tone={v.status === "READY" ? "success" : v.status === "MAINTENANCE" ? "warning" : "neutral"}>{v.status}</Badge>}><p className="font-extrabold">{v.plateNumber}</p><p className="mt-2 text-sm text-muted">{v.driverName || "Driver not assigned"}{v.vendor ? ` · ${v.vendor}` : ""}</p><p className="mt-4 text-xs font-bold text-muted">{v._count?.routes ?? 0} assigned routes</p></Card>)}</div> : <Empty title="No fleet yet" sub="Add the vehicles your employees use every day." />}</div>; }
function VehicleForm({ onDone }: { onDone: () => Promise<void> }) { const [form, setForm] = useState({ name: "", plateNumber: "", type: "12-seater shuttle", capacity: "12", vendor: "", driverName: "", driverPhone: "" }); const [error, setError] = useState<string>(); const save = async () => { try { await api("POST", "/admin/enterprise/fleet", { ...form, capacity: Number(form.capacity), status: "READY" }); await onDone(); } catch { setError("Enter the vehicle name, plate number and capacity."); } }; return <Card title="Add vehicle" sub="Store only what operations needs to run the service." icon="plus" tone="lime"><div className="grid gap-4 md:grid-cols-2"><Input label="Vehicle name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Shuttle 03" /><Input label="Plate number" value={form.plateNumber} onChange={(e) => setForm({ ...form, plateNumber: e.target.value })} placeholder="DL 01 NS 2403" /><Input label="Vehicle type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} /><Input label="Seat capacity" type="number" min="1" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /><Input label="Vendor (optional)" value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} /><Input label="Driver name (optional)" value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} /><Input label="Driver phone (optional)" value={form.driverPhone} onChange={(e) => setForm({ ...form, driverPhone: e.target.value })} /></div>{error && <p className="mt-3 text-sm font-bold text-danger">{error}</p>}<Button className="mt-5" onClick={save}>Add vehicle</Button></Card>; }

function BookingsTab({ bookings, routes, reload, busy }: { bookings: Booking[]; routes: Route[]; reload: () => Promise<void>; busy: boolean }) { return <div className="flex flex-col gap-6"><PageHeader title="Seat bookings" sub="Confirm who is travelling today without losing the route capacity picture." /><Card title="Today" sub={`${bookings.length} bookings on the current service date`} icon="users" tone="violet"><div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="border-b border-line text-xs uppercase tracking-wider text-muted"><tr><th className="pb-3">Employee</th><th className="pb-3">Route</th><th className="pb-3">Status</th><th className="pb-3">Date</th></tr></thead><tbody className="divide-y divide-line">{bookings.map((b) => <tr key={b.id}><td className="py-4 font-extrabold">{b.membership.user.name}<span className="block text-xs font-semibold text-muted">{b.membership.user.email}</span></td><td className="py-4 font-semibold">{b.route.name}</td><td className="py-4"><Badge tone={b.status === "CONFIRMED" ? "success" : b.status === "REQUESTED" ? "warning" : "neutral"}>{b.status}</Badge></td><td className="py-4 font-semibold text-muted">{String(b.travelDate).slice(0, 10)}</td></tr>)}{!bookings.length && <tr><td colSpan={4} className="py-8 text-center text-muted">No bookings for today.</td></tr>}</tbody></table></div></Card><BookingForm routes={routes} onDone={reload} /></div>; }
function BookingForm({ routes, onDone }: { routes: Route[]; onDone: () => Promise<void> }) { const [form, setForm] = useState({ membershipId: "", routeId: routes[0]?.id ?? "", travelDate: new Date().toISOString().slice(0, 10) }); return <Card title="Add an employee seat" sub="Use this for managed allocations; employees can later be self-served through the same API." icon="plus" tone="blue"><div className="grid gap-4 md:grid-cols-3"><Input label="Employee membership ID" value={form.membershipId} onChange={(e) => setForm({ ...form, membershipId: e.target.value })} placeholder="Paste membership UUID" /><Select label="Route" value={form.routeId} onChange={(e) => setForm({ ...form, routeId: e.target.value })}>{routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select><Input label="Travel date" type="date" value={form.travelDate} onChange={(e) => setForm({ ...form, travelDate: e.target.value })} /></div><Button className="mt-5" onClick={async () => { await api("POST", "/admin/enterprise/bookings", form); await onDone(); }}>Confirm seat</Button></Card>; }
function Empty({ title, sub }: { title: string; sub: string }) { return <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center"><p className="font-extrabold">{title}</p><p className="mt-1 text-sm text-muted">{sub}</p></div>; }

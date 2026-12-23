"use client";

import { useCallback, useEffect, useState } from "react";
import { BUS_DOCUMENTS } from "@rydo/shared";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Button, Card, EmptyState, Input, Notice, Select, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Plate } from "@/components/trip-bits";
import { CampusGate, CampusHero, CampusModal, Check, PaperChip, Problems, Tile, useCampusRoles, useRunner, type CampusBus } from "@/components/campus-bits";
import { MapView } from "@/components/map/map-view";

const empty = { number: "", plateNumber: "", seats: "40", hasCctv: false, hasGps: false, gpsDeviceId: "", gpsToken: "", inWorkshop: false, fitnessUntil: "", insuranceUntil: "", permitUntil: "", pucUntil: "" };
type Form = typeof empty;
const toForm = (b: CampusBus): Form => ({ number: b.number, plateNumber: b.plateNumber, seats: String(b.seats), hasCctv: b.hasCctv, hasGps: b.hasGps, gpsDeviceId: b.gpsDeviceId ?? "", gpsToken: "", inWorkshop: b.inWorkshop, fitnessUntil: b.fitnessUntil ?? "", insuranceUntil: b.insuranceUntil ?? "", permitUntil: b.permitUntil ?? "", pucUntil: b.pucUntil ?? "" });
const toBody = (f: Form) => ({ ...f, seats: Number(f.seats), fitnessUntil: f.fitnessUntil || null, insuranceUntil: f.insuranceUntil || null, permitUntil: f.permitUntil || null, pucUntil: f.pucUntil || null });

/** W-06 Buses, like the prototype: each bus with seats, route, papers and GPS / CCTV chips. */
export default function CampusBusesPage() {
  const { org } = useSession();
  const { transport } = useCampusRoles();
  const [buses, setBuses] = useState<CampusBus[]>();
  const [form, setForm] = useState<Form>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [expandedBus, setExpandedBus] = useState<string | null>(null);
  const [filter, setFilter] = useState<"ALL" | "READY" | "ATTENTION" | "ON_ROUTE" | "UNASSIGNED">("ALL");
  const load = useCallback(() => api<CampusBus[]>("GET", "/admin/campus/buses").then(setBuses), []);
  const { busy, msg, setMsg, fields, run } = useRunner(load);
  useEffect(() => {
    if (org) load().catch(() => setMsg({ tone: "error", text: "Could not load the buses." }));
  }, [org, load, setMsg]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(() => (editing ? api("PATCH", `/admin/campus/buses/${editing}`, toBody(form)) : api("POST", "/admin/campus/buses", toBody(form))), editing ? "Bus saved." : `${form.number} added.`);
    if (ok) {
      setForm(empty);
      setEditing(null);
      setOpen(false);
    }
  }
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const ready = buses?.filter((b) => !b.problems.length).length ?? 0;
  const seats = buses?.reduce((n, b) => n + b.seats, 0) ?? 0;
  const due = buses?.reduce((n, b) => n + b.papers.filter((p) => p.state !== "OK").length, 0) ?? 0;
  const visibleBuses = buses?.filter((b) => {
    if (filter === "READY") return !b.problems.length;
    if (filter === "ATTENTION") return b.problems.length > 0;
    if (filter === "ON_ROUTE") return b.routes.length > 0;
    if (filter === "UNASSIGNED") return b.routes.length === 0;
    return true;
  });

  return (
    <CampusGate>
      <section className="flex max-w-7xl flex-col gap-6">
        <CampusHero
          title="Buses"
          action={transport && <Button variant="lime" className="h-11" onClick={() => { setEditing(null); setForm(empty); setOpen(true); }}><Icon name="plus" size={16} />Add a bus</Button>}
        />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          <Tile icon="car" label="Buses ready" loading={!buses} value={`${ready}/${buses?.length ?? 0}`} tone={buses && buses.length && ready === buses.length ? "lime" : "white"} />
          <Tile icon="users" label="Student seats" loading={!buses} value={seats} delay={50} />
          <Tile icon="file" label="Papers to renew" loading={!buses} value={due} sub="Missing, expired or due in 30 days" tone={due ? "amber" : "white"} delay={100} />
        </div>

        {transport && open && (
          <CampusModal title={editing ? `Edit ${form.number}` : "Add a bus"} subtitle="Update the bus details and equipment." onClose={() => { setEditing(null); setForm(empty); setOpen(false); }}>
            <form onSubmit={save} className="grid gap-4 sm:grid-cols-3">
              <Input id="b-number" label="Bus name or number" placeholder="Bus 7" required value={form.number} onChange={set("number")} error={fields.number} />
              <Input id="b-plate" label="Number plate" placeholder="RJ14 PA 7009" required value={form.plateNumber} onChange={set("plateNumber")} error={fields.plateNumber} />
              <Input id="b-seats" label="Student seats" type="number" min={1} max={100} required value={form.seats} onChange={set("seats")} error={fields.seats} />
              <Input id="b-gps-device" label="GPS device ID" placeholder="tracker-001" value={form.gpsDeviceId} onChange={set("gpsDeviceId")} error={fields.gpsDeviceId} />
              <Input id="b-gps-token" label={editing ? "New GPS token (optional)" : "GPS token"} type="password" placeholder="Device API token" value={form.gpsToken} onChange={set("gpsToken")} error={fields.gpsToken} />
              {BUS_DOCUMENTS.map((d) => (
                <Input key={d.key} id={`b-${d.key}`} label={`${d.label} valid till`} type="date" value={form[d.key]} onChange={set(d.key)} error={fields[d.key]} />
              ))}
              <div className="flex flex-col gap-2 sm:col-span-3 sm:flex-row sm:gap-6">
                <Check label="GPS fitted" checked={form.hasGps} onChange={(v) => setForm({ ...form, hasGps: v })} />
                <Check label="CCTV fitted" checked={form.hasCctv} onChange={(v) => setForm({ ...form, hasCctv: v })} />
              </div>
              <div className="flex gap-2 sm:col-span-3">
                <Button type="submit" loading={busy}>{editing ? "Save bus" : "Add bus"}</Button>
                <Button type="button" variant="ghost" onClick={() => { setEditing(null); setForm(empty); setOpen(false); }}>Cancel</Button>
              </div>
            </form>
          </CampusModal>
        )}

        {buses && buses.length > 0 && (
          <div className="flex items-end justify-between gap-3 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-line/70">
            <Select id="bus-filter" label="Show buses" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              <option value="ALL">All buses ({buses.length})</option>
              <option value="READY">Ready ({ready})</option>
              <option value="ATTENTION">Needs attention ({buses.length - ready})</option>
              <option value="ON_ROUTE">Assigned to a route ({buses.filter((b) => b.routes.length).length})</option>
              <option value="UNASSIGNED">Not assigned ({buses.filter((b) => !b.routes.length).length})</option>
            </Select>
            <span className="pb-2 text-xs font-bold text-muted">Showing {visibleBuses?.length ?? 0} of {buses.length}</span>
          </div>
        )}

        {!buses ? (
          <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-56" />)}</div>
        ) : buses.length === 0 ? (
          <EmptyState icon="car" title="No buses yet">{transport ? "Add your first bus with its papers." : "The transport team has not added buses yet."}</EmptyState>
        ) : !visibleBuses?.length ? (
          <EmptyState icon="car" title="No buses match this filter">Try another filter to show more buses.</EmptyState>
        ) : (
          <div className="flex flex-col gap-2">
            {visibleBuses.map((b, i) => {
              const ok = !b.problems.length;
              const expanded = expandedBus === b.id;
              return (
                <article key={b.id} style={{ animationDelay: `${i * 40}ms` }} className={`animate-rise overflow-hidden rounded-[24px] border-l-4 bg-white shadow-soft ring-1 ring-line/70 ${ok ? "border-l-lime" : "border-l-danger"}`}>
                  <button type="button" className={`group flex w-full items-center gap-4 p-4 text-left transition-all hover:bg-[#F8FAFC] sm:p-5 ${ok ? "" : "bg-red-50/40"}`} onClick={() => setExpandedBus(expanded ? null : b.id)} aria-expanded={expanded}>
                    <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-sm ring-1 ring-black/5 ${ok ? "bg-lime text-ink" : "bg-red-100 text-danger"}`}>
                      <Icon name="car" size={26} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-extrabold sm:text-xl">{b.number}</span>
                        <Plate plate={b.plateNumber} />
                      </span>
                      <span className="flex items-center gap-2 text-xs font-bold text-muted sm:text-sm">
                        <Icon name="users" size={14} /> {b.seats} student seats
                      </span>
                    </span>
                    <span className="hidden min-w-0 max-w-[250px] flex-1 flex-col items-start gap-1 md:flex">
                      <span className="text-[10px] font-extrabold uppercase tracking-[1.2px] text-muted">Route</span>
                      <span className="flex max-w-full items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 text-sm font-extrabold text-ink">
                        <Icon name="route" size={14} className="text-muted" />
                        <span className="truncate">{b.routes.length ? b.routes.map((r) => r.name).join(", ") : "Not assigned"}</span>
                      </span>
                    </span>
                    {ok ? <Badge tone="success" dot>Ready</Badge> : <Badge tone="danger">Cannot run</Badge>}
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${expanded ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-muted group-hover:border-ink group-hover:text-ink"}`} aria-hidden="true">
                      <Icon name="chevronDown" size={17} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
                    </span>
                  </button>
                  {expanded && <div className="flex flex-col gap-4 border-t border-line bg-[#FBFCFE] p-4 sm:p-5">
                    <div className="flex items-center gap-3 rounded-2xl bg-ink p-4 text-white">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-lime text-ink"><Icon name="car" size={21} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-extrabold">{b.number}</span>
                        <span className="block text-xs font-semibold text-[#B8C2D6]">Fleet vehicle · {b.plateNumber}</span>
                      </span>
                      {ok ? <Badge tone="lime">Ready to run</Badge> : <Badge tone="danger">Needs attention</Badge>}
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="rounded-2xl border border-line bg-white p-4 shadow-sm">
                        <p className="mb-1 text-[11px] font-extrabold uppercase tracking-[1.2px] text-muted">Assigned route</p>
                        <p className="flex items-center gap-2 font-extrabold"><Icon name="route" size={16} />{b.routes.length ? b.routes.map((r) => r.name).join(", ") : "Not assigned"}</p>
                      </div>
                      <div className="rounded-2xl border border-line bg-white p-4 shadow-sm">
                        <p className="mb-1 text-[11px] font-extrabold uppercase tracking-[1.2px] text-muted">Capacity</p>
                        <p className="font-extrabold">{b.seats} student seats</p>
                      </div>
                      <div className="rounded-2xl border border-line bg-white p-4 shadow-sm">
                        <p className="mb-1 text-[11px] font-extrabold uppercase tracking-[1.2px] text-muted">Registration</p>
                        <p className="font-extrabold"><Plate plate={b.plateNumber} /></p>
                      </div>
                    </div>
                    <div className="rounded-2xl border border-line p-4">
                      <p className="mb-3 text-xs font-extrabold uppercase tracking-[1.2px] text-muted">Documents</p>
                      <div className="flex flex-wrap gap-1.5">
                        {b.papers.map((p) => <PaperChip key={p.key} label={p.label} state={p.state} until={p.until} daysLeft={p.daysLeft} />)}
                      </div>
                    </div>
                    <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
                      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                        <div><p className="text-sm font-extrabold">Live bus location</p><p className="text-xs text-muted">{b.gps?.seenAt ? `Last update ${new Date(b.gps.seenAt).toLocaleString("en-IN")}` : "Waiting for the first GPS update"}</p></div>
                        <Badge tone={b.gps?.seenAt && Date.now() - Date.parse(b.gps.seenAt) < 5 * 60 * 1000 ? "success" : "neutral"}>{b.gps?.seenAt && Date.now() - Date.parse(b.gps.seenAt) < 5 * 60 * 1000 ? "Live" : "Offline"}</Badge>
                      </div>
                      {b.gps ? <MapView className="h-64 rounded-none border-0 shadow-none" vehicles={[{ id: b.id, at: { lat: b.gps.lat, lng: b.gps.lng }, label: b.number }]} followId={b.id} /> : <div className="flex h-40 flex-col items-center justify-center gap-2 bg-surface-2 text-center"><Icon name="locate" size={24} className="text-muted" /><p className="text-sm font-extrabold">No GPS location yet</p><p className="text-xs text-muted">Connect the tracker and send its first location update.</p></div>}
                    </div>
                    <div className="rounded-2xl border border-line p-4">
                      <p className="mb-3 text-xs font-extrabold uppercase tracking-[1.2px] text-muted">Equipment</p>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={b.hasGps ? "info" : "neutral"}><Icon name="locate" size={13} />GPS {b.hasGps ? "fitted" : "not fitted"}</Badge>
                        <Badge tone={b.hasCctv ? "info" : "neutral"}><Icon name="shield" size={13} />CCTV {b.hasCctv ? "fitted" : "not fitted"}</Badge>
                      </div>
                    </div>
                    <Problems items={b.problems.filter((p) => !/missing|ended|no .* date/i.test(p))} />
                    {transport && (
                      <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-3">
                        <Button variant="soft" className="h-9" onClick={() => { setEditing(b.id); setForm(toForm(b)); setOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Icon name="pencil" size={15} />Edit</Button>
                        {!b.routes.length && <Button variant="soft" className="h-9" disabled={busy} onClick={() => confirm(`Delete ${b.number}?`) && run(() => api("DELETE", `/admin/campus/buses/${b.id}`), "Bus deleted.")}><Icon name="x" size={15} />Delete</Button>}
                      </div>
                    )}
                  </div>}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </CampusGate>
  );
}

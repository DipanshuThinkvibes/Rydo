"use client";

import { useCallback, useEffect, useState } from "react";
import { STUDENT_IMPORT_COLUMNS } from "@rydo/shared";
import { api, apiWithMeta } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Avatar, Badge, Button, Card, EmptyState, Input, Notice, Select, Skeleton, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";
import { CampusGate, CampusHero, CampusModal, Check, Tile, parseCsv, routeColor, useCampusRoles, useRunner, type CampusRoute, type CampusStudent } from "@/components/campus-bits";

const emptyStudent = { admissionNo: "", name: "", className: "", section: "", stopId: "", staffNote: "" };
type StudentForm = typeof emptyStudent;
const studentBody = (f: StudentForm) => ({ admissionNo: f.admissionNo, name: f.name, className: f.className, section: f.section || null, stopId: f.stopId || null, staffNote: f.staffNote || null });
const toForm = (s: CampusStudent): StudentForm => ({ admissionNo: s.admissionNo, name: s.name, className: s.className, section: s.section ?? "", stopId: s.stop?.id ?? "", staffNote: s.staffNote ?? "" });
type Meta = { total: number; shown: number; seatLimit: number | null; seatsUsed: number };

interface ImportResult {
  rows: { line: number; ok: boolean; errors: string[]; student: { admissionNo: string; name: string; className: string; route: string; stop: string; parentEmail: string } | null }[];
  summary: { rows: number; ok: number; withErrors: number; seatProblem: string | null; saved: boolean };
}

/** W-08 Students, like the prototype: search, route picklist, Import CSV, Add student; a student shows who may collect them. */
export default function CampusStudentsPage() {
  const { org } = useSession();
  const { students: canEdit } = useCampusRoles();
  const [rows, setRows] = useState<CampusStudent[]>();
  const [meta, setMeta] = useState<Meta>();
  const [routes, setRoutes] = useState<CampusRoute[]>([]);
  const [q, setQ] = useState("");
  const [routeId, setRouteId] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<StudentForm | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [parent, setParent] = useState({ name: "", relation: "Mother", email: "", phone: "", isPrimary: true });
  const [pickup, setPickup] = useState({ name: "", relation: "", phone: "" });
  const [adding, setAdding] = useState<"parent" | "pickup" | null>(null);
  const [csv, setCsv] = useState<Record<string, string>[] | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (routeId) params.set("routeId", routeId);
    const [list, r] = await Promise.all([apiWithMeta<CampusStudent[], Meta>("GET", `/admin/campus/students?${params}`), api<CampusRoute[]>("GET", "/admin/campus/routes")]);
    setRows(list.data);
    setMeta(list.meta);
    setRoutes(r);
  }, [q, routeId]);
  const { busy, msg, setMsg, fields, run } = useRunner(load);
  useEffect(() => {
    if (!org) return;
    const t = setTimeout(() => load().catch(() => setMsg({ tone: "error", text: "Could not load students." })), 250);
    return () => clearTimeout(t);
  }, [org, load, setMsg]);

  const stops = routes.flatMap((r) => r.stops.map((s) => ({ id: s.id, label: `${r.name} · ${s.name} (${s.pickupTime})` })));
  const colorOfRoute = (id: string | undefined) => routeColor(routes.findIndex((r) => r.id === id));
  const selected = rows?.find((s) => s.id === open) ?? null;
  const noParent = rows?.filter((s) => s.guardians.length === 0).length ?? 0;
  const joined = rows?.filter((s) => s.guardians.some((g) => g.joined)).length ?? 0;
  const noStop = rows?.filter((s) => !s.stop && s.transport === "ACTIVE").length ?? 0;

  async function saveStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const ok = await run(() => (editing ? api("PATCH", `/admin/campus/students/${editing}`, studentBody(form)) : api("POST", "/admin/campus/students", studentBody(form))), editing ? "Student saved." : `${form.name} added.`);
    if (ok) {
      setForm(null);
      setEditing(null);
    }
  }
  async function readFile(file: File) {
    setResult(null);
    const parsed = parseCsv(await file.text());
    if (!parsed.length) {
      setMsg({ tone: "error", text: "The file has no rows. The first row must be the column names." });
      return;
    }
    setCsv(parsed);
    await sendImport(parsed, true);
  }
  async function sendImport(data: Record<string, string>[], preview: boolean) {
    await run(async () => setResult(await api<ImportResult>("POST", "/admin/campus/students/import", { preview, rows: data })), preview ? "File checked. Nothing is saved yet." : "Import finished.");
  }

  return (
    <CampusGate>
      <section className="flex max-w-7xl flex-col gap-6">
        <CampusHero
          title="Students & parents"
          action={
            canEdit && (
              <span className="flex gap-1.5">
                <Button variant="ghost" className="h-11 border-0" onClick={() => { setForm(emptyStudent); setEditing(null); }}><Icon name="plus" size={16} />Add student</Button>
                <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-lime px-5 text-sm font-extrabold text-ink hover:bg-lime-hover">
                  <Icon name="file" size={16} />
                  Import CSV
                  <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ""; }} />
                </label>
              </span>
            )
          }
        />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Tile icon="users" label="On the bus" loading={!meta} value={meta?.seatsUsed ?? ""} sub={meta?.seatLimit !== null && meta ? `Licence covers ${meta.seatLimit}` : undefined} />
          <Tile icon="user" label="Parent joined" loading={!rows} value={`${joined}/${rows?.length ?? 0}`} tone="white" delay={50} />
          <Tile icon="alert" label="No parent invited" loading={!rows} value={noParent} tone={noParent ? "amber" : "white"} delay={100} />
          <Tile icon="locate" label="No bus stop" loading={!rows} value={noStop} tone={noStop ? "amber" : "white"} delay={150} />
        </div>

        {result && csv && (
          <Card title={`Import: ${result.summary.ok} of ${result.summary.rows} rows ready`} icon="file" tone={result.summary.withErrors || result.summary.seatProblem ? "orange" : "lime"} sub={result.summary.saved ? "Saved. New parents were sent an invite." : result.summary.withErrors ? "Fix the rows below in your file and choose it again. Nothing is saved while any row has an error." : "Everything checks out. Nothing is saved until you press Save."}
            aside={<button type="button" className="text-sm font-extrabold text-lime underline" onClick={() => { setResult(null); setCsv(null); }}>Close</button>}
          >
            <div className="flex flex-col gap-3">
              {result.summary.seatProblem && <Notice tone="error">{result.summary.seatProblem}</Notice>}
              <p className="text-xs text-muted">Columns: {STUDENT_IMPORT_COLUMNS.join(", ")}. Route and stop must match the names on the Routes page.</p>
              <ul className="flex max-h-80 flex-col divide-y divide-line overflow-y-auto scroll-quiet">
                {result.rows.map((r) => (
                  <li key={r.line} className="flex flex-wrap items-start gap-3 py-2 text-sm">
                    <span className="w-14 shrink-0 font-bold text-muted">Row {r.line}</span>
                    <span className="min-w-0 flex-1 font-semibold">{r.student ? `${r.student.admissionNo} · ${r.student.name} · Class ${r.student.className}${r.student.stop ? ` · ${r.student.stop}` : ""}` : "Could not read this row"}</span>
                    {r.ok ? <Badge tone="success">OK</Badge> : <Badge tone="danger">{r.errors.length} {r.errors.length === 1 ? "error" : "errors"}</Badge>}
                    {!r.ok && <span className="basis-full pl-[68px] font-semibold text-danger">{r.errors.join(". ")}</span>}
                  </li>
                ))}
              </ul>
              {!result.summary.saved && result.summary.withErrors === 0 && !result.summary.seatProblem && <Button className="self-start" loading={busy} onClick={() => sendImport(csv, false)}>Save {result.summary.rows} students</Button>}
            </div>
          </Card>
        )}

        {form && (
          <CampusModal title={editing ? `Edit ${form.name}` : "Add a student"} subtitle="Update the student's bus assignment and details." onClose={() => { setForm(null); setEditing(null); }}>
            <form onSubmit={saveStudent} className="grid gap-4 sm:grid-cols-3">
              <Input id="st-adm" label="Admission number" required value={form.admissionNo} onChange={(e) => setForm({ ...form, admissionNo: e.target.value })} error={fields.admissionNo} />
              <Input id="st-name" label="Full name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={fields.name} />
              <div className="grid grid-cols-2 gap-3">
                <Input id="st-class" label="Class" placeholder="4" required value={form.className} onChange={(e) => setForm({ ...form, className: e.target.value })} error={fields.className} />
                <Input id="st-sec" label="Section" placeholder="B" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <Select id="st-stop" label="Bus stop" value={form.stopId} onChange={(e) => setForm({ ...form, stopId: e.target.value })}>
                  <option value="">No stop yet</option>
                  {stops.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </Select>
                {fields.stopId && <span className="text-sm font-semibold text-danger">{fields.stopId}</span>}
              </div>
              <Input id="st-note" label="Note for the attendant" placeholder="Inhaler in bag" value={form.staffNote} onChange={(e) => setForm({ ...form, staffNote: e.target.value })} />
              <div className="flex gap-2 sm:col-span-3">
                <Button type="submit" loading={busy}>{editing ? "Save" : "Add student"}</Button>
                <Button type="button" variant="ghost" onClick={() => { setForm(null); setEditing(null); }}>Cancel</Button>
              </div>
            </form>
          </CampusModal>
        )}

        <div className="flex flex-wrap gap-3">
          <label className="relative flex-[1_1_280px]">
            <span className="sr-only">Search</span>
            <Icon name="search" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input className={`${fieldClass} w-full pl-11`} placeholder="Search by name, admission number or parent" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <label>
            <span className="sr-only">Route</span>
            <select className={`${fieldClass} px-3`} value={routeId} onChange={(e) => setRouteId(e.target.value)}>
              <option value="">All routes</option>
              {routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
        </div>

        {!rows ? (
          <Skeleton className="h-96" />
        ) : rows.length === 0 ? (
          <EmptyState icon="users" title="No students found">{q || routeId ? "Try another search or route." : canEdit ? "Add students one by one or import a CSV file." : "The school has not added students yet."}</EmptyState>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
            <div className="overflow-hidden rounded-[24px] bg-white shadow-soft ring-1 ring-line/70">
              <ul className="flex flex-col divide-y divide-line">
                {rows.map((s) => {
                  const p = s.guardians.find((g) => g.isPrimary) ?? s.guardians[0];
                  return (
                    <li key={s.id}>
                      <button type="button" onClick={() => { setOpen(s.id); if (window.innerWidth < 1280) setTimeout(() => document.getElementById("student-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }} className={`flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2 ${open === s.id ? "bg-surface-2" : ""}`}>
                        <Avatar name={s.name} tone={s.needsHandoverCode ? "orange" : "sky"} size={42} />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-extrabold">{s.name}</span>
                            <span className="text-xs text-muted">Class {s.className}{s.section ? `-${s.section}` : ""} · {s.admissionNo}</span>
                          </span>
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted">
                            {s.route ? (
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOfRoute(s.route.id) }} />
                                <span className="truncate font-bold text-ink">{s.route.name}</span> · {s.stop?.name}
                              </span>
                            ) : (
                              <span>No stop</span>
                            )}
                            {p && <span className="truncate">· {p.name} ({p.relation})</span>}
                          </span>
                        </span>
                        <span className="shrink-0">
                          {s.transport === "STOPPED" ? <Badge tone="neutral">Transport stopped</Badge> : !p ? <Badge tone="warning">No parent</Badge> : s.guardians.some((g) => g.joined) ? <Badge tone="success">Active</Badge> : <Badge tone="info">Invite sent</Badge>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {meta && meta.total > meta.shown && <p className="px-5 py-3 text-xs text-muted">Showing {meta.shown} of {meta.total}. Search to narrow the list.</p>}
            </div>

            {selected ? (
              <aside id="student-panel" className="flex h-fit scroll-mt-24 flex-col overflow-hidden rounded-[24px] bg-white shadow-lift ring-1 ring-line/70 xl:sticky xl:top-20">
                <div className="relative flex items-center gap-4 overflow-hidden bg-ink p-5 text-white">
                  <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-32 w-32 rounded-full bg-lime/20 blur-3xl" />
                  <Avatar name={selected.name} tone="lime" size={56} />
                  <span className="relative flex min-w-0 flex-1 flex-col">
                    <span className="text-lg font-extrabold">{selected.name}</span>
                    <span className="text-sm text-[#B8C2D6]">Class {selected.className}{selected.section ? `-${selected.section}` : ""} · {selected.admissionNo}</span>
                  </span>
                  <button type="button" aria-label="Close" className="relative rounded-xl p-2 text-[#B8C2D6] hover:bg-white/10 hover:text-white" onClick={() => setOpen(null)}><Icon name="x" size={18} /></button>
                </div>
                <div className="flex flex-col gap-4 p-5">
                  <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: selected.route ? colorOfRoute(selected.route.id) : "#94a3b8" }}><Icon name="route" size={18} /></span>
                    <span className="flex flex-col text-sm">
                      <b>{selected.route ? selected.route.name : "No bus stop yet"}</b>
                      {selected.stop && <span className="text-muted">{selected.stop.name} · pickup {selected.stop.pickupTime} · drop {selected.stop.dropTime}</span>}
                    </span>
                  </div>
                  {selected.needsHandoverCode && <Badge tone="lime"><Icon name="key" size={13} />Handed over only with the parent&apos;s code</Badge>}
                  {selected.staffNote && (
                    <div className="flex items-start gap-3 rounded-2xl bg-warning-bg p-3 text-sm font-semibold text-warning">
                      <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
                      <span><b>Note for the attendant:</b> {selected.staffNote}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-[1.5px] text-muted">Who may collect at the stop</h3>
                    {selected.guardians.length === 0 && selected.pickups.length === 0 && <p className="text-sm text-muted">Nobody yet. Invite a parent first.</p>}
                    {selected.guardians.map((g) => (
                      <div key={g.id} className="flex items-center gap-3 rounded-2xl p-2 ring-1 ring-line/70">
                        <Avatar name={g.name} tone="sky" size={38} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-extrabold">{g.name} <span className="font-semibold text-muted">· {g.relation}</span></span>
                          <span className="truncate text-xs text-muted">{g.email}{g.phone ? ` · ${g.phone}` : ""}</span>
                        </span>
                        {g.isPrimary ? <Badge tone="lime">Primary</Badge> : g.joined ? <Badge tone="success">Allowed</Badge> : <Badge tone="info">Invite sent</Badge>}
                      </div>
                    ))}
                    {selected.pickups.map((p) => (
                      <div key={p.id} className="flex items-center gap-3 rounded-2xl p-2 ring-1 ring-line/70">
                        <Avatar name={p.name} tone="orange" size={38} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-extrabold">{p.name} <span className="font-semibold text-muted">· {p.relation}</span></span>
                          <span className="text-xs text-muted">{p.phone}</span>
                        </span>
                        {p.approved ? <Badge tone="success">Allowed</Badge> : canEdit ? <Button variant="soft" className="h-8 px-3" disabled={busy} onClick={() => run(() => api("POST", `/admin/campus/pickups/${p.id}/approve`), "Approved.")}>Approve</Button> : <Badge tone="warning">Waiting</Badge>}
                        {canEdit && <button type="button" aria-label={`Remove ${p.name}`} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-danger" disabled={busy} onClick={() => run(() => api("DELETE", `/admin/campus/pickups/${p.id}`), "Removed.")}><Icon name="x" size={15} /></button>}
                      </div>
                    ))}
                  </div>

                  {canEdit && adding === null && (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="soft" className="h-9" onClick={() => setAdding("parent")}><Icon name="mail" size={15} />Invite parent</Button>
                      <Button variant="soft" className="h-9" onClick={() => setAdding("pickup")}><Icon name="user" size={15} />Add pickup person</Button>
                    </div>
                  )}
                  {canEdit && adding === "parent" && (
                    <CampusModal title="Invite a parent" subtitle={`Send access for ${selected.name}.`} onClose={() => setAdding(null)}>
                    <form
                      className="flex flex-col gap-3"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (await run(() => api("POST", `/admin/campus/students/${selected.id}/guardians`, { ...parent, phone: parent.phone || null }), `Invite sent to ${parent.email}.`)) {
                          setParent({ name: "", relation: "Mother", email: "", phone: "", isPrimary: false });
                          setAdding(null);
                          setOpen(null);
                        }
                      }}
                    >
                      <Input id="g-name" label="Parent name" required value={parent.name} onChange={(e) => setParent({ ...parent, name: e.target.value })} error={fields.name} />
                      <div className="grid grid-cols-2 gap-2">
                        <Select id="g-rel" label="Relation" value={parent.relation} onChange={(e) => setParent({ ...parent, relation: e.target.value })}>
                          {["Mother", "Father", "Guardian", "Grandparent"].map((r) => <option key={r}>{r}</option>)}
                        </Select>
                      <Input id="g-phone" label="Mobile number (OTP login)" required value={parent.phone} onChange={(e) => setParent({ ...parent, phone: e.target.value })} error={fields.phone} />
                      </div>
                      <Input id="g-email" label="Email (confirmation copy)" type="email" required value={parent.email} onChange={(e) => setParent({ ...parent, email: e.target.value })} error={fields.email} />
                      <p className="rounded-2xl bg-surface-2 p-3 text-xs font-semibold leading-5 text-muted">We’ll send the parent an email and mobile message with the school name, student name, and steps to sign in using this mobile number and a one-time password.</p>
                      <Check label="Primary contact" checked={parent.isPrimary} onChange={(v) => setParent({ ...parent, isPrimary: v })} />
                      <div className="flex gap-2">
                        <Button type="submit" className="h-10" loading={busy}>Send invite</Button>
                        <Button type="button" variant="ghost" className="h-10" onClick={() => setAdding(null)}>Cancel</Button>
                      </div>
                    </form>
                    </CampusModal>
                  )}
                  {canEdit && adding === "pickup" && (
                    <CampusModal title="Add pickup person" subtitle={`Add someone allowed to collect ${selected.name}.`} onClose={() => setAdding(null)}>
                    <form
                      className="grid grid-cols-2 gap-3"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (await run(() => api("POST", `/admin/campus/students/${selected.id}/pickups`, pickup), `${pickup.name} may now collect ${selected.name}.`)) {
                          setPickup({ name: "", relation: "", phone: "" });
                          setAdding(null);
                        }
                      }}
                    >
                      <Input id="p-name" label="Name" required value={pickup.name} onChange={(e) => setPickup({ ...pickup, name: e.target.value })} />
                      <Input id="p-rel" label="Relation" placeholder="Grandfather" required value={pickup.relation} onChange={(e) => setPickup({ ...pickup, relation: e.target.value })} />
                      <Input id="p-phone" label="Phone" required value={pickup.phone} onChange={(e) => setPickup({ ...pickup, phone: e.target.value })} />
                      <div className="flex items-end gap-2">
                        <Button type="submit" className="h-11" disabled={busy}>Add</Button>
                        <Button type="button" variant="ghost" className="h-11" onClick={() => setAdding(null)}>Cancel</Button>
                      </div>
                    </form>
                    </CampusModal>
                  )}

                  {canEdit && (
                    <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                      <Button variant="ghost" className="h-9" onClick={() => { setForm(toForm(selected)); setEditing(selected.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Icon name="pencil" size={15} />Edit or change stop</Button>
                      <Button variant="ghost" className="h-9" disabled={busy} onClick={() => (selected.transport === "ACTIVE" ? confirm(`Stop bus transport for ${selected.name}? Parents lose the live bus.`) : true) && run(() => api("POST", `/admin/campus/students/${selected.id}/transport`, { transport: selected.transport === "ACTIVE" ? "STOPPED" : "ACTIVE" }), selected.transport === "ACTIVE" ? "Transport stopped." : "Transport restarted.")}>
                        {selected.transport === "ACTIVE" ? "Stop transport" : "Restart transport"}
                      </Button>
                    </div>
                  )}
                </div>
              </aside>
            ) : (
              <div className="hidden h-fit flex-col items-center gap-3 rounded-[24px] border-2 border-dashed border-line-strong p-10 text-center text-sm text-muted xl:flex">
                <Icon name="user" size={28} />
                Pick a student to see their stop, who may collect them and the note for the attendant.
              </div>
            )}
          </div>
        )}
      </section>
    </CampusGate>
  );
}

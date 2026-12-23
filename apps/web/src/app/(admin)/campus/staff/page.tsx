"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Avatar, Badge, Button, Card, EmptyState, Input, Notice, Select, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { CampusGate, CampusHero, CampusModal, PillTabs, Problems, Tile, useCampusRoles, useRunner, type CampusStaff } from "@/components/campus-bits";

const empty = { kind: "DRIVER" as "DRIVER" | "ATTENDANT", name: "", phone: "", email: "", policeCheck: "PENDING" as CampusStaff["policeCheck"], idProofType: "" as CampusStaff["idProofType"] | "", idProofNumber: "", idProofFile: null as File | null, licenceNumber: "", licenceUntil: "" };
type Form = typeof empty;
const toBody = (f: Form) => ({ kind: f.kind, name: f.name, phone: f.phone, email: f.email || null, policeCheck: f.policeCheck, idProofType: f.idProofType || null, idProofNumber: f.idProofNumber || null, licenceNumber: f.kind === "DRIVER" ? f.licenceNumber || null : null, licenceUntil: f.kind === "DRIVER" ? f.licenceUntil || null : null });
const POLICE = { PENDING: <Badge tone="warning">Police check pending</Badge>, VERIFIED: <Badge tone="success">Police verified ✓</Badge>, FAILED: <Badge tone="danger">Police check failed</Badge> };

/** W-07 Drivers & attendants, like the prototype: people with police check, licence and leave chips. */
export default function CampusStaffPage() {
  const { org } = useSession();
  const { transport } = useCampusRoles();
  const [staff, setStaff] = useState<CampusStaff[]>();
  const [show, setShow] = useState<"DRIVER" | "ATTENDANT">("DRIVER");
  const [form, setForm] = useState<Form>(empty);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [expandedStaff, setExpandedStaff] = useState<string | null>(null);
  const [leave, setLeave] = useState<{ id: string; from: string; until: string } | null>(null);
  const load = useCallback(() => api<CampusStaff[]>("GET", "/admin/campus/staff").then(setStaff), []);
  const { busy, msg, setMsg, fields, run } = useRunner(load);
  useEffect(() => {
    if (org) load().catch(() => setMsg({ tone: "error", text: "Could not load drivers and attendants." }));
  }, [org, load, setMsg]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(async () => {
      const result = await api<{ id: string }>(editing ? "PATCH" : "POST", editing ? `/admin/campus/staff/${editing}` : "/admin/campus/staff", toBody(form));
      const id = editing ?? result.id;
      if (form.idProofFile) {
        const upload = new FormData();
        upload.append("file", form.idProofFile);
        await api("POST", `/admin/campus/staff/${id}/id-proof`, upload);
      }
    }, editing ? "Saved." : `${form.name} added.`);
    if (ok) {
      setForm({ ...empty, kind: form.kind });
      setEditing(null);
      setOpen(false);
    }
  }
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const list = staff?.filter((s) => s.kind === show) ?? [];
  const active = staff?.filter((s) => s.active) ?? [];
  const cleared = active.filter((s) => !s.problems.length).length;
  const pending = active.filter((s) => s.policeCheck !== "VERIFIED").length;
  const away = active.filter((s) => s.onLeaveToday).length;

  return (
    <CampusGate>
      <section className="flex max-w-7xl flex-col gap-6">
        <CampusHero
          title="Drivers & attendants"
          action={transport && <Button variant="lime" className="h-11" onClick={() => { setEditing(null); setForm({ ...empty, kind: show }); setOpen(true); }}><Icon name="plus" size={16} />Add a person</Button>}
        />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Tile icon="users" label="Cleared for duty" loading={!staff} value={`${cleared}/${active.length}`} tone={staff && active.length && cleared === active.length ? "lime" : "white"} />
          <Tile icon="wheel" label="Drivers" loading={!staff} value={active.filter((s) => s.kind === "DRIVER").length} delay={50} />
          <Tile icon="shield" label="Police checks pending" loading={!staff} value={pending} sub="No duty until verified" tone={pending ? "amber" : "white"} delay={100} />
          <Tile icon="calendar" label="On leave today" loading={!staff} value={away} tone={away ? "amber" : "white"} delay={150} />
        </div>

        {transport && open && (
          <CampusModal title={editing ? `Edit ${form.name}` : "Add a driver or attendant"} subtitle="Nobody goes on duty without police verification." onClose={() => { setEditing(null); setForm(empty); setOpen(false); }}>
            <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
              {!editing && (
                <div className="sm:col-span-2">
                  <PillTabs label="Role" value={form.kind} onChange={(kind) => setForm({ ...form, kind })} options={[{ value: "DRIVER", label: "Driver" }, { value: "ATTENDANT", label: "Attendant" }]} />
                </div>
              )}
              <Input id="s-name" label="Full name" required value={form.name} onChange={set("name")} error={fields.name} />
              <Input id="s-phone" label="Mobile number" required value={form.phone} onChange={set("phone")} error={fields.phone} />
              <div className="flex flex-col gap-1">
                <Input id="s-email" label="Email for the staff app (optional)" type="email" value={form.email} onChange={set("email")} error={fields.email} disabled={!!editing && !!staff?.find((x) => x.id === editing)?.email} />
                <span className="text-xs text-muted">Sign-in by mobile number comes once an SMS provider is chosen.</span>
              </div>
              <Select id="s-police" label="Police verification" value={form.policeCheck} onChange={set("policeCheck")}>
                <option value="PENDING">Pending</option>
                <option value="VERIFIED">Verified</option>
                <option value="FAILED">Failed</option>
              </Select>
              <Select id="s-id-type" label="Valid ID proof" value={form.idProofType ?? ""} onChange={set("idProofType")} required={!editing}>
                <option value="">Choose ID proof</option>
                <option value="AADHAAR">Aadhaar</option>
                <option value="PAN">PAN card</option>
                <option value="PASSPORT">Passport</option>
                <option value="VOTER_ID">Voter ID</option>
                <option value="DRIVING_LICENCE">Driving licence</option>
                <option value="OTHER">Other government ID</option>
              </Select>
              <Input id="s-id-number" label="ID proof number" required={!editing} value={form.idProofNumber} onChange={set("idProofNumber")} error={fields.idProofNumber} />
              <label className="flex min-h-[74px] flex-col justify-center gap-1 rounded-2xl border-[1.5px] border-dashed border-line-strong bg-surface-2 px-3 text-sm font-bold">
                <span>ID proof file {editing ? "(replace if needed)" : ""}</span>
                <input id="s-id-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required={!editing} onChange={(e) => setForm({ ...form, idProofFile: e.target.files?.[0] ?? null })} className="text-xs font-semibold text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-ink file:px-2.5 file:py-1.5 file:text-xs file:font-extrabold file:text-white" />
              </label>
              {form.kind === "DRIVER" && (
                <>
                  <Input id="s-lic" label="Driving licence number" required value={form.licenceNumber} onChange={set("licenceNumber")} error={fields.licenceNumber} />
                  <Input id="s-licu" label="Licence valid till" type="date" required value={form.licenceUntil} onChange={set("licenceUntil")} error={fields.licenceUntil} />
                </>
              )}
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" loading={busy}>{editing ? "Save" : "Add"}</Button>
                <Button type="button" variant="ghost" onClick={() => { setEditing(null); setForm(empty); setOpen(false); }}>Cancel</Button>
              </div>
            </form>
          </CampusModal>
        )}

        <PillTabs
          label="Show"
          value={show}
          onChange={setShow}
          options={[
            { value: "DRIVER", label: "Drivers", count: staff?.filter((s) => s.kind === "DRIVER").length },
            { value: "ATTENDANT", label: "Attendants", count: staff?.filter((s) => s.kind === "ATTENDANT").length },
          ]}
        />

        {!staff ? (
          <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44" />)}</div>
        ) : list.length === 0 ? (
          <EmptyState icon="users" title={show === "DRIVER" ? "No drivers yet" : "No attendants yet"}>{transport ? "Use Add a person to add them." : "The transport team has not added anyone yet."}</EmptyState>
        ) : (
          <div className="flex flex-col gap-2">
            {list.map((s, i) => (
              <article key={s.id} style={{ animationDelay: `${i * 40}ms` }} className={`animate-rise overflow-hidden rounded-[24px] border-l-4 bg-white shadow-soft ring-1 ring-line/70 ${s.active ? "border-l-lime" : "border-l-line-strong opacity-60"}`}>
                <button type="button" className="group flex w-full items-center gap-4 p-4 text-left transition-colors hover:bg-[#F8FAFC] sm:p-5" onClick={() => setExpandedStaff(expandedStaff === s.id ? null : s.id)} aria-expanded={expandedStaff === s.id}>
                  <Avatar name={s.name} tone={s.kind === "DRIVER" ? "ink" : "orange"} size={52} verified={s.policeCheck === "VERIFIED"} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-lg font-extrabold">{s.name}</span>
                    <span className="flex items-center gap-1.5 text-sm text-muted"><Icon name="phone" size={14} />{s.phone}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-sm font-bold"><Icon name="route" size={14} className="text-muted" />{s.routes.length ? s.routes.map((r) => r.name).join(", ") : <span className="font-semibold text-muted">Not on a route</span>}</span>
                  </span>
                  {!s.active ? <Badge tone="neutral">Left</Badge> : s.problems.length ? <Badge tone="warning">Not cleared</Badge> : <Badge tone="success" dot>On duty</Badge>}
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${expandedStaff === s.id ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-muted group-hover:border-ink group-hover:text-ink"}`} aria-hidden="true"><Icon name="chevronDown" size={17} className={`transition-transform ${expandedStaff === s.id ? "rotate-180" : ""}`} /></span>
                </button>
                {expandedStaff === s.id && <div className="flex flex-col gap-3 border-t border-line bg-[#FBFCFE] p-4 sm:p-5">
                <div className="flex items-center gap-3 rounded-2xl bg-ink p-4 text-white">
                  <Avatar name={s.name} tone={s.kind === "DRIVER" ? "ink" : "orange"} size={44} verified={s.policeCheck === "VERIFIED"} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-extrabold">{s.name}</span>
                    <span className="block text-xs font-semibold text-[#B8C2D6]">{s.kind === "DRIVER" ? "Driver" : "Attendant"} · {s.email || "No email added"}</span>
                  </span>
                  {!s.active ? <Badge tone="neutral">Inactive</Badge> : s.problems.length ? <Badge tone="warning">Needs attention</Badge> : <Badge tone="lime">Ready for duty</Badge>}
                </div>
                <div className="flex flex-wrap gap-1.5 rounded-2xl border border-line bg-white p-4 shadow-sm">
                  <p className="basis-full text-[11px] font-extrabold uppercase tracking-[1.2px] text-muted">Credentials & access</p>
                  {POLICE[s.policeCheck]}
                  {s.kind === "DRIVER" && s.licenceUntil && <Badge tone={s.problems.some((p) => p.includes("licence")) ? "danger" : "info"}><Icon name="key" size={13} />Licence till {s.licenceUntil}</Badge>}
                  {s.onLeaveFrom && <Badge tone={s.onLeaveToday ? "warning" : "neutral"}><Icon name="calendar" size={13} />Leave {s.onLeaveFrom} → {s.onLeaveUntil}</Badge>}
                  <Badge tone={s.hasSignIn ? "lime" : "neutral"}>{s.hasSignIn ? "Has app sign-in" : "No app sign-in"}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm">
                  <div className="min-w-48 flex-1">
                    <p className="text-[11px] font-extrabold uppercase tracking-[1.2px] text-muted">Valid ID proof</p>
                    <p className="mt-1 text-sm font-extrabold">{s.idProofType ? s.idProofType.replaceAll("_", " ") : "Not added"}</p>
                    <p className="mt-0.5 text-sm text-muted">{s.idProofNumber || "Add an ID proof number"}</p>
                  </div>
                  {s.idProofUrl ? <a className="inline-flex h-9 items-center gap-2 rounded-xl bg-ink px-3 text-xs font-extrabold text-white transition hover:bg-ink/90" href={s.idProofUrl} target="_blank" rel="noreferrer"><Icon name="file" size={14} />View document</a> : <Badge tone="warning">Document not uploaded</Badge>}
                </div>
                {s.active && <Problems items={s.problems} />}
                {leave?.id === s.id && (
                  <form
                    className="flex flex-wrap items-end gap-3 rounded-2xl bg-surface-2 p-3"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await run(() => api("PUT", `/admin/campus/staff/${s.id}/leave`, { from: leave.from, until: leave.until }), `Leave saved for ${s.name}.`)) setLeave(null);
                    }}
                  >
                    <Input id={`lf-${s.id}`} label="First day" type="date" required value={leave.from} onChange={(e) => setLeave({ ...leave, from: e.target.value })} />
                    <Input id={`lu-${s.id}`} label="Last day" type="date" required value={leave.until} onChange={(e) => setLeave({ ...leave, until: e.target.value })} error={fields.until} />
                    <Button type="submit" className="h-11" loading={busy}>Save leave</Button>
                    <Button type="button" variant="ghost" className="h-11" onClick={() => setLeave(null)}>Cancel</Button>
                  </form>
                )}
                {transport && s.active && leave?.id !== s.id && (
                  <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                    <Button variant="soft" className="h-9" onClick={() => { setEditing(s.id); setForm({ kind: s.kind, name: s.name, phone: s.phone, email: s.email ?? "", policeCheck: s.policeCheck, idProofType: s.idProofType ?? "", idProofNumber: s.idProofNumber ?? "", idProofFile: null, licenceNumber: s.licenceNumber ?? "", licenceUntil: s.licenceUntil ?? "" }); setOpen(true); }}><Icon name="pencil" size={15} />Edit</Button>
                    {s.onLeaveFrom ? (
                      <Button variant="soft" className="h-9" disabled={busy} onClick={() => run(() => api("PUT", `/admin/campus/staff/${s.id}/leave`, { from: null, until: null }), `${s.name} is back from leave.`)}><Icon name="check" size={15} />End leave</Button>
                    ) : (
                      <Button variant="soft" className="h-9" onClick={() => { setExpandedStaff(s.id); setLeave({ id: s.id, from: "", until: "" }); }}><Icon name="calendar" size={15} />Add leave</Button>
                    )}
                    <Button variant="soft" className="h-9" disabled={busy} onClick={() => confirm(`${s.name} has left? They come off every route and lose app sign-in.`) && run(() => api("POST", `/admin/campus/staff/${s.id}/active`, { active: false }), `${s.name} marked as left.`)}><Icon name="logout" size={15} />Has left</Button>
                  </div>
                )}
                {transport && !s.active && (
                  <Button variant="soft" className="h-9 self-start" disabled={busy} onClick={() => run(() => api("POST", `/admin/campus/staff/${s.id}/active`, { active: true }), `${s.name} is active again.`)}>Bring back</Button>
                )}
                </div>}
              </article>
            ))}
          </div>
        )}
      </section>
    </CampusGate>
  );
}

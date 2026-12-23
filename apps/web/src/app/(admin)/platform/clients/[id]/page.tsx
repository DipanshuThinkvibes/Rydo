"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { IMPORT_ROLES_FOR, LICENSE_INFO, ORG_DETAIL_LABEL, ORG_FEATURE_INFO, type OrgDetails, type OrgFeatures } from "@rydo/shared";
import { LicenseControls } from "@/components/license-actions";
import { STATE_LABEL, dayLabel, leftLabel, stateTone, type LicenseRow } from "@/lib/licenses";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtDay } from "@/lib/format";
import { statusLabel, statusTone, type ClientDetail } from "@/lib/platform-types";
import { Avatar, Badge, Button, Card, Input, Notice, Skeleton, Toggle, fieldClass } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { ClientStructure } from "@/components/client-structure";
import { EmployeeImport } from "@/components/employee-import";
import { BillingCard, ReportCard, RulesCard } from "@/components/client-care";
import { DeleteCompanyCard, DownloadDataButton } from "@/components/company-data";

type Msg = { tone: "ok" | "error"; text: string } | undefined;
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York"];

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useSession();
  const [c, setC] = useState<ClientDetail | null>(null);
  const [licences, setLicences] = useState<LicenseRow[] | null>(null);
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [imports, setImports] = useState(0);
  const { left: leftColRef, right: rightColRef, float: optionsRef, side: optionsSide } = useShorterColumn(c !== null);
  const load = useCallback(() => api<ClientDetail>("GET", `/admin/platform/organizations/${id}`), [id]);
  const loadLicences = useCallback(() => api<LicenseRow[]>("GET", `/admin/platform/organizations/${id}/licenses`).then(setLicences, () => setLicences([])), [id]);
  useEffect(() => {
    if (!me?.user.isPlatformAdmin) return;
    load().then(setC, (e) => setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "Could not load this client." }));
    loadLicences();
  }, [me, load, loadLicences]);

  async function act(key: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(key);
    setMsg(undefined);
    try {
      await fn();
      setC(await load());
      if (ok) setMsg({ tone: "ok", text: ok });
      return true;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? (e.fields ? Object.values(e.fields)[0] : e.message) : "That didn't work." });
      return false;
    } finally {
      setBusy(null);
    }
  }

  if (!me?.user.isPlatformAdmin) return <Notice tone="error">RYDO owner team only.</Notice>;
  if (!c)
    return msg ? (
      <Notice tone="error">{msg.text}</Notice>
    ) : (
      <div className="flex w-full flex-col gap-4"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>
    );

  const s = c.stats;
  const patch = (body: object, ok: string) => act("patch", () => api("PATCH", `/admin/platform/organizations/${c.id}`, body), ok);
  const activeLicences = (licences ?? []).filter((l) => l.state === "ACTIVE");
  const tiles: { k: string; v: string | number; sub?: string; icon: IconName; warn?: boolean }[] = [
    { k: "Employees", v: c.maxEmployees ? `${s?.activeMembers ?? 0} / ${c.maxEmployees}` : s?.activeMembers ?? 0, sub: s?.pendingMembers ? `${s.pendingMembers} waiting for HR` : c.maxEmployees ? "of the seat limit" : "no seat limit", icon: "users", warn: !!c.maxEmployees && (s?.activeMembers ?? 0) >= c.maxEmployees * 0.9 },
    { k: "Active licences", v: licences === null ? "…" : activeLicences.length, sub: activeLicences.map((l) => LICENSE_INFO[l.product].label).join(", ") || "none active", icon: "badge" },
    { k: "Offices", v: c.offices.length, sub: c.offices.find((o) => o.isDefault)?.name ?? (c.offices.length ? undefined : "none yet"), icon: "building" },
    { k: "Setup", v: `${c.setup.filter((x) => x.done).length} / ${c.setup.length}`, sub: c.setup.every((x) => x.done) ? "complete" : "steps done", icon: "layers" },
  ];

  const options = (
    <div ref={optionsRef}>
      <Features c={c} busy={busy === "patch"} onToggle={(k, v) => patch({ features: { [k]: v } }, `${ORG_FEATURE_INFO[k].label} switched ${v ? "on" : "off"}.`)} />
    </div>
  );

  return (
    <section className="flex w-full flex-col gap-6">
      <Link href="/platform/clients" className="flex w-fit items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"><Icon name="arrowLeft" size={16} /> Clients</Link>

      <div className="relative flex animate-rise flex-col gap-6 overflow-clip rounded-[28px] bg-ink p-6 text-white shadow-lift sm:p-8">
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-lime/15 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#2563eb]/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar name={c.name} tone="lime" size={64} />
            <div className="min-w-0">
              <h1 className="flex flex-wrap items-center gap-2 text-3xl font-extrabold">
                <span className="break-words">{c.name}</span> <Badge tone={statusTone(c.status)} dot={c.status === "ACTIVE"}>{statusLabel(c.status)}</Badge>
              </h1>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#B8C2D6]">
                <span className="flex items-center gap-1.5"><Icon name="globe" size={14} /> {c.emailDomains.join(", ")}</span>
                <span className="flex items-center gap-1.5"><Icon name="clock" size={14} /> {c.timezone}</span>
                <span>Client since {fmtDay(c.createdAt)}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="lime" onClick={() => setEditing(!editing)} aria-expanded={editing}>
              <Icon name="pencil" size={16} /> {editing ? "Close editing" : "Edit client details"}
            </Button>
            {c.status === "ACTIVE" ? (
              <Button variant="ghost" className="border-white/20 bg-white/5 text-white hover:border-white" loading={busy === "patch"} onClick={() => confirm(`Put ${c.name} on hold? Nobody at the company can use RYDO until you activate it again.`) && patch({ status: "SUSPENDED" }, "Client is on hold.")}>
                <Icon name="ban" size={16} />
                Put on hold
              </Button>
            ) : (
              <Button variant="ghost" className="border-white/20 bg-white/5 text-white hover:border-white" loading={busy === "patch"} onClick={() => patch({ status: "ACTIVE" }, "Client is active again.")}>
                <Icon name="check" size={16} />
                Activate
              </Button>
            )}
            <DownloadDataButton c={c} className="border-white/20 bg-white/5 text-white hover:border-white" />
            <Button variant="danger" aria-expanded={deleting} title={c.status === "SUSPENDED" ? undefined : "Put the company on hold first"} onClick={() => setDeleting(!deleting)}>
              <Icon name="x" size={16} /> Inactive company
            </Button>
          </div>
        </div>
        <div className="relative grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((t, i) => (
            <div key={t.k} style={{ animationDelay: `${i * 50}ms` }} className="flex animate-rise flex-col gap-1.5 rounded-2xl bg-white/[.06] p-4 ring-1 ring-white/10">
              <span className="flex items-center gap-2 text-base font-extrabold text-white/90"><Icon name={t.icon} size={17} className="text-lime" /> {t.k}</span>
              <span className={`text-3xl font-extrabold tabular-nums sm:text-4xl ${t.warn ? "text-warning" : ""}`}>{t.v}</span>
              {t.sub && <span className="truncate text-sm font-bold text-[#B8C2D6]">{t.sub}</span>}
            </div>
          ))}
        </div>
      </div>

      {deleting && <DeleteCompanyCard c={c} onClose={() => setDeleting(false)} />}
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      {editing && (
        <EditClientCard
          c={c}
          busy={busy === "edit"}
          onCancel={() => setEditing(false)}
          onSave={async (body) => {
            if (await act("edit", () => api("PATCH", `/admin/platform/organizations/${c.id}`, body), "Client details saved.")) setEditing(false);
          }}
        />
      )}

      <LicensesCard orgId={c.id} rows={licences} onChanged={loadLicences} />

      <BillingCard c={c} onSaved={() => load().then(setC)} />

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div ref={leftColRef} className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <OrgDetailsCard c={c} busy={busy === "details"} onSave={(details) => act("details", () => api("PATCH", `/admin/platform/organizations/${c.id}`, { details }), "Company details saved.")} />
          <RulesCard c={c} onApplied={(template) => act("policy", () => api("POST", `/admin/platform/organizations/${c.id}/policy`, { template }), "Ride rules updated from the template.")} />
          <ReportCard orgId={c.id} since={c.createdAt} company={c.name} />
          {optionsSide === "left" && options}
        </div>
        <div ref={rightColRef} className="flex min-w-0 flex-col gap-6">
          <SetupCard c={c} busy={busy === "remind"} onRemind={() => act("remind", () => api("POST", `/admin/platform/organizations/${c.id}/remind-setup`), "Reminder emailed to the org admin.")} />
          <ContactCard c={c} onEdit={() => setEditing(true)} />
          <Card title="Company Admins" sub="People who run RYDO for this client." icon="users" tone="lime" className="flex flex-col gap-3">
            {c.admins.length === 0 ? <p className="text-sm text-muted">No admins yet.</p> : (
              <ul className="flex flex-col gap-2">
                {c.admins.map((a) => (
                  <li key={a.membershipId} className="flex items-center gap-3 rounded-2xl bg-surface p-2.5 text-sm">
                    <Avatar name={a.name} size={34} />
                    <span className="min-w-0">
                      <span className="block truncate font-extrabold">{a.name}</span>
                      <span className="block truncate text-sm text-muted">{a.email}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-sm text-muted">The company&apos;s own Org admin adds and removes admins.</p>
          </Card>
          {optionsSide === "right" && options}
        </div>
      </div>

      {/* Shown again after an import, which may have added teams. */}
      <ClientStructure key={imports} orgId={c.id} />
      <EmployeeImport endpoint={`/admin/platform/organizations/${c.id}/employees/import`} domain={c.emailDomains[0] ?? "company.com"} roles={IMPORT_ROLES_FOR.PLATFORM} platform onDone={() => { setImports((n) => n + 1); void load().then(setC); }} />

    </section>
  );
}

/** Everything RYDO may change about the client in one form: name, domains, time zone, seat limit, contact, notes. */
function EditClientCard({ c, busy, onSave, onCancel }: { c: ClientDetail; busy: boolean; onSave: (body: object) => void; onCancel: () => void }) {
  const [f, setF] = useState({
    name: c.name,
    domains: c.emailDomains.join(", "),
    timezone: c.timezone,
    limit: c.maxEmployees ? String(c.maxEmployees) : "",
    contactName: c.contact.name ?? "",
    contactEmail: c.contact.email ?? "",
    contactPhone: c.contact.phone ?? "",
    notes: c.notes ?? "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === "limit" ? e.target.value.replace(/\D/g, "") : e.target.value });
  const zones = ZONES.includes(c.timezone) ? ZONES : [c.timezone, ...ZONES];
  return (
    <Card title="Edit Client Details" sub="Changes are saved to this client's history." icon="pencil" tone="lime">
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          const domains = f.domains.split(/[\s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean);
          const body: Record<string, unknown> = {
            maxEmployees: f.limit ? Number(f.limit) : null,
            contactName: f.contactName.trim() || null,
            contactEmail: f.contactEmail.trim() || null,
            contactPhone: f.contactPhone.trim() || null,
            notes: f.notes.trim() || null,
          };
          if (f.name.trim() !== c.name) body.name = f.name.trim();
          if (domains.join(",") !== c.emailDomains.join(",")) body.emailDomains = domains;
          if (f.timezone !== c.timezone) body.timezone = f.timezone;
          onSave(body);
        }}
      >
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-extrabold text-muted">Company</legend>
          <Input id="e-name" label="Company name" value={f.name} onChange={set("name")} required minLength={2} maxLength={120} />
          <Input id="e-domains" label="Work email domains (comma between)" value={f.domains} onChange={set("domains")} required />
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            Time zone
            <select className={`${fieldClass} px-3`} value={f.timezone} onChange={set("timezone")}>
              {zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </label>
          <Input id="e-limit" label="Seat limit (active employees)" inputMode="numeric" placeholder="No limit" value={f.limit} onChange={set("limit")} />
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-extrabold text-muted">Contact at the company</legend>
          <Input id="e-cname" label="Name" value={f.contactName} onChange={set("contactName")} />
          <Input id="e-cemail" label="Email" type="email" value={f.contactEmail} onChange={set("contactEmail")} />
          <Input id="e-cphone" label="Phone" value={f.contactPhone} onChange={set("contactPhone")} />
        </fieldset>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Internal notes (RYDO only)
          <textarea rows={3} maxLength={2000} value={f.notes} onChange={set("notes")} className="rounded-2xl border-[1.5px] border-line-strong bg-surface p-3 text-sm font-semibold outline-none focus:border-ink focus:bg-white" placeholder="Contract dates, special terms, who to call…" />
        </label>
        <p className="text-sm text-muted">Changing the email domains changes who can sign up. People who already joined keep their accounts.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>Save changes</Button>
          <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

/** Who to call and the plan, at a glance. */
function ContactCard({ c, onEdit }: { c: ClientDetail; onEdit: () => void }) {
  const rows: [IconName, string, string | null][] = [
    ["user", "Contact", c.contact.name],
    ["mail", "Email", c.contact.email],
    ["phone", "Phone", c.contact.phone],
    ["users", "Seat limit", c.maxEmployees ? `${c.maxEmployees} employees` : "No limit"],
    ["ticket", "Plan", c.plan.name ? `${c.plan.name}${c.plan.seatPrice !== null ? ` · ₹${c.plan.seatPrice.toLocaleString("en-IN")} a seat` : ""}` : null],
  ];
  return (
    <Card title="Contact and Plan" sub="Who to call at this client." icon="ticket" tone="blue" aside={<button type="button" onClick={onEdit} className="h-9 rounded-full bg-white px-4 text-sm font-extrabold text-ink transition-transform hover:-translate-y-0.5">Edit</button>} className="flex flex-col gap-2">
      <dl className="flex flex-col gap-2">
        {rows.map(([icon, k, v]) => (
          <div key={k} className="flex items-center gap-3 rounded-2xl bg-surface p-2.5 text-sm">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white"><Icon name={icon} size={15} /></span>
            <span className="min-w-0">
              <dt className="text-sm font-bold text-muted">{k}</dt>
              <dd className="break-words font-extrabold">{v || <span className="font-semibold text-muted">Not added</span>}</dd>
            </span>
          </div>
        ))}
      </dl>
      {c.notes && <p className="rounded-2xl bg-warning-bg p-3 text-xs text-ink"><b>RYDO note:</b> {c.notes}</p>}
    </Card>
  );
}

/** Registered name, CIN, year, PAN, GSTIN, owner, address: from the onboarding form; RYDO can correct them. */
function OrgDetailsCard({ c, busy, onSave }: { c: ClientDetail; busy: boolean; onSave: (d: Partial<OrgDetails>) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const keys = Object.keys(ORG_DETAIL_LABEL) as (keyof OrgDetails)[];
  const has = keys.some((k) => c.details[k] !== undefined && c.details[k] !== "");
  const start = () => {
    setF(Object.fromEntries(keys.map((k) => [k, c.details[k] === undefined ? "" : String(c.details[k])])));
    setEditing(true);
  };
  return (
    <Card title="Company Details" sub="Registration, PAN and owner." icon="file" tone="blue" aside={!editing && <button type="button" onClick={start} className="h-9 rounded-full bg-white px-4 text-sm font-extrabold text-ink transition-transform hover:-translate-y-0.5">{has ? "Edit" : "Add details"}</button>} className="flex flex-col gap-3">
      {!editing ? (
        has ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            {keys.filter((k) => c.details[k] !== undefined && c.details[k] !== "").map((k) => (
              <div key={k} className={`rounded-2xl bg-surface p-3 ${k === "registeredAddress" || k === "legalName" ? "sm:col-span-2" : ""}`}>
                <dt className="text-sm font-bold text-muted">{ORG_DETAIL_LABEL[k]}</dt>
                <dd className="break-words font-extrabold">{String(c.details[k])}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="rounded-2xl bg-surface p-4 text-sm text-muted">No company details yet. They come from the onboarding form, or add them here.</p>
        )
      ) : (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const out: Record<string, unknown> = {};
            for (const k of keys) if (f[k]?.trim()) out[k] = k === "registrationYear" ? Number(f[k]) : f[k].trim();
            if (await onSave(out as Partial<OrgDetails>)) setEditing(false);
          }}
        >
          {keys.map((k) => (
            <div key={k} className={k === "registeredAddress" || k === "legalName" ? "sm:col-span-2" : ""}>
              <Input id={`d-${k}`} label={ORG_DETAIL_LABEL[k]} inputMode={k === "registrationYear" ? "numeric" : undefined} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            </div>
          ))}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" loading={busy}>Save details</Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** What this client may use. Each product works only while its licence is valid. */
function LicensesCard({ orgId, rows, onChanged }: { orgId: string; rows: LicenseRow[] | null; onChanged: () => void }) {
  const load = onChanged;
  return (
    <Card title="Licences" sub="A product works only while its licence is valid. When one ends or is put on hold, it stops for every employee at once." icon="badge" tone="violet" className="flex flex-col gap-4">
      {rows === null && <Skeleton className="h-32" />}
      <div className="grid gap-4 lg:grid-cols-3">
        {rows?.map((l) => (
          <div key={l.product} className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-extrabold">{LICENSE_INFO[l.product].label}{LICENSE_INFO[l.product].soon ? " (coming later)" : ""}</p>
                <p className="text-sm text-muted">{LICENSE_INFO[l.product].hint}</p>
              </div>
              <Badge tone={stateTone(l.state, l.daysLeft)}>{STATE_LABEL[l.state]}</Badge>
            </div>
            {l.state !== "NONE" && (
              <p className="text-sm">
                <span className="text-muted">Valid until</span> <b>{dayLabel(l.expiresAt)}</b>
                {leftLabel(l) && <span className="ml-1 text-xs font-bold text-warning">{leftLabel(l)}</span>}
                {l.statusReason && (l.state === "SUSPENDED" || l.state === "REVOKED") && <span className="mt-1 block text-sm text-muted">{l.statusReason}</span>}
                {l.notes && <span className="mt-1 block text-sm text-muted">{l.notes}</span>}
                {l.remindedDays != null && l.state === "ACTIVE" && <span className="mt-1 flex items-center gap-1 text-sm font-bold text-muted"><Icon name="mail" size={12} /> Org admin reminded {l.remindedDays === 1 ? "1 day" : `${l.remindedDays} days`} before the end</span>}
              </p>
            )}
            <LicenseControls orgId={orgId} product={l.product} state={l.state} endsOn={l.expiresAt} startsOn={l.startsAt} notes={l.notes} limits={l} onChanged={load} />
          </div>
        ))}
      </div>
    </Card>
  );
}

function Features({ c, busy, onToggle }: { c: ClientDetail; busy: boolean; onToggle: (k: keyof OrgFeatures, v: boolean) => void }) {
  const keys = (Object.keys(ORG_FEATURE_INFO) as (keyof OrgFeatures)[]).filter((k) => !ORG_FEATURE_INFO[k].module);
  return (
    <Card title={<>Options {busy && <span className="text-xs font-bold text-lime">saving…</span>}</>} sub="Only RYDO can change these. Products follow the licences above." icon="layers" tone="orange" className="flex flex-col gap-3">
      <div className="divide-y divide-line rounded-2xl bg-surface px-4 py-1">
        {keys.map((k) => (
          <div key={k} className="flex items-center gap-2">
            <div className="flex-1">
              <Toggle label={ORG_FEATURE_INFO[k].label + (ORG_FEATURE_INFO[k].soon ? " (coming later)" : "")} hint={ORG_FEATURE_INFO[k].hint} checked={c.features[k]} onChange={(v) => onToggle(k, v)} />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}


/** Where a new client is in its first setup. The reminder emails the org admins the steps still open. */
function SetupCard({ c, busy, onRemind }: { c: ClientDetail; busy: boolean; onRemind: () => void }) {
  const done = c.setup.filter((s) => s.done).length;
  const all = done === c.setup.length;
  return (
    <Card title="Setup Progress" sub={all ? "Everything is set up." : `${done} of ${c.setup.length} steps done.`} icon="layers" tone="lime" className="flex flex-col gap-3">
      <div className="h-2 overflow-hidden rounded-full bg-line-strong" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={c.setup.length} aria-valuenow={done}>
        <span style={{ width: `${(done / Math.max(1, c.setup.length)) * 100}%` }} className="block h-full rounded-full bg-lime" />
      </div>
      {!all && <ul className="flex flex-col gap-2">
        {c.setup.map((s) => (
          <li key={s.key} className="flex items-center gap-2 text-sm">
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${s.done ? "bg-success-bg text-success" : "bg-surface-2 text-muted"}`}><Icon name={s.done ? "check" : "clock"} size={13} /></span>
            <span className={s.done ? "" : "font-extrabold"}>{s.label}</span>
          </li>
        ))}
      </ul>}
      {all && <p className="text-sm text-muted">The org admin, office, licence, employees and first ride are all in place.</p>}
      {!all && <Button variant="ghost" className="h-9 self-start" loading={busy} onClick={onRemind}>Remind the org admin</Button>}
    </Card>
  );
}

/**
 * Two card columns whose heights depend on the client's data (setup steps, company details, admins).
 * One card may sit in either column: it goes where both columns end closest together, on wide screens only.
 */
function useShorterColumn(ready: boolean) {
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const float = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<"left" | "right">("right");
  useEffect(() => {
    const l = left.current;
    const r = right.current;
    if (!ready || !l || !r || typeof ResizeObserver === "undefined") return;
    const GAP = 24; // gap-6
    const wide = window.matchMedia("(min-width: 1024px)");
    const place = () => {
      setSide((now) => {
        const f = float.current;
        if (!wide.matches || !f) return "right";
        const fh = f.offsetHeight + GAP;
        const lh = l.offsetHeight - (now === "left" ? fh : 0);
        const rh = r.offsetHeight - (now === "right" ? fh : 0);
        const ifLeft = Math.abs(lh + fh - rh);
        const ifRight = Math.abs(rh + fh - lh);
        // Move only for a clear gain, so the card never jumps back and forth.
        if (now === "right" && ifLeft + 40 < ifRight) return "left";
        if (now === "left" && ifRight + 40 < ifLeft) return "right";
        return now;
      });
    };
    const ro = new ResizeObserver(place);
    ro.observe(l);
    ro.observe(r);
    wide.addEventListener("change", place);
    place();
    return () => {
      ro.disconnect();
      wide.removeEventListener("change", place);
    };
  }, [ready]);
  return { left, right, float, side };
}

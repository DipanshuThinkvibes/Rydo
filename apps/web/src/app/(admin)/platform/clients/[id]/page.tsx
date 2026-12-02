"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { LICENSE_INFO, ORG_DETAIL_LABEL, ORG_FEATURE_INFO, type OrgDetails, type OrgFeatures } from "@rydo/shared";
import { LicenseControls } from "@/components/license-actions";
import { STATE_LABEL, dayLabel, leftLabel, stateTone, type LicenseRow } from "@/lib/licenses";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtDay } from "@/lib/format";
import { statusTone, type ClientDetail } from "@/lib/platform-types";
import { Avatar, Badge, Button, Card, Input, Notice, Skeleton, Toggle } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { ClientStructure } from "@/components/client-structure";

type Msg = { tone: "ok" | "error"; text: string } | undefined;

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useSession();
  const [c, setC] = useState<ClientDetail | null>(null);
  const [licences, setLicences] = useState<LicenseRow[] | null>(null);
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState<string | null>(null);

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
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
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
      <div className="flex max-w-6xl flex-col gap-4"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>
    );

  const s = c.stats;
  const patch = (body: object, ok: string) => act("patch", () => api("PATCH", `/admin/platform/organizations/${c.id}`, body), ok);
  const activeLicences = (licences ?? []).filter((l) => l.state === "ACTIVE");
  const tiles: { k: string; v: string | number; sub?: string; icon: IconName; warn?: boolean }[] = [
    { k: "Total employees", v: c.maxEmployees ? `${s?.activeMembers ?? 0} / ${c.maxEmployees}` : s?.activeMembers ?? 0, sub: s?.pendingMembers ? `${s.pendingMembers} waiting for HR` : c.maxEmployees ? "of the seat limit" : "no seat limit", icon: "users", warn: !!c.maxEmployees && (s?.activeMembers ?? 0) >= c.maxEmployees * 0.9 },
    { k: "Licences provided", v: licences === null ? "…" : activeLicences.length, sub: activeLicences.map((l) => LICENSE_INFO[l.product].label).join(", ") || "none active", icon: "badge" },
    { k: "Office locations", v: c.offices.length, sub: c.offices.find((o) => o.isDefault)?.name ?? (c.offices.length ? undefined : "none yet"), icon: "building" },
    { k: "Company admins", v: c.admins.length, sub: c.admins.slice(0, 2).map((a) => a.name.split(" ")[0]).join(", ") || undefined, icon: "shield" },
  ];

  return (
    <section className="flex max-w-6xl flex-col gap-6">
      <Link href="/platform/clients" className="flex w-fit items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"><Icon name="arrowLeft" size={16} /> Clients</Link>

      <div className="relative flex animate-rise flex-col gap-5 overflow-hidden rounded-[26px] bg-ink p-6 text-white shadow-lift sm:p-7">
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-lime/15 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#2563eb]/20 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={c.name} tone="lime" size={64} />
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[3px] text-lime">Client</p>
              <h1 className="flex flex-wrap items-center gap-2 text-3xl font-extrabold">
                {c.name} <Badge tone={c.status === "ACTIVE" ? "lime" : statusTone(c.status)}>{c.status === "SUSPENDED" ? "paused" : c.status.toLowerCase()}</Badge>
              </h1>
              <p className="text-sm text-[#B8C2D6]">{c.emailDomains.join(", ")} · client since {fmtDay(c.createdAt)}</p>
            </div>
          </div>
          {c.status === "ACTIVE" ? (
            <Button variant="ghost" className="border-white/20 bg-white/5 text-white hover:border-white" loading={busy === "patch"} onClick={() => confirm(`Pause ${c.name}? Nobody at the company can use RYDO until you activate it again.`) && patch({ status: "SUSPENDED" }, "Client paused.")}>
              Pause client
            </Button>
          ) : (
            <Button variant="lime" loading={busy === "patch"} onClick={() => patch({ status: "ACTIVE" }, "Client is active again.")}>
              Activate
            </Button>
          )}
        </div>
        <div className="relative grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((t, i) => (
            <div key={t.k} style={{ animationDelay: `${i * 50}ms` }} className="flex animate-rise flex-col gap-1.5 rounded-2xl bg-white/[.06] p-4 ring-1 ring-white/10">
              <span className="flex items-center gap-2 text-xs font-bold text-[#B8C2D6]"><Icon name={t.icon} size={15} className="text-lime" /> {t.k}</span>
              <span className={`text-3xl font-extrabold tabular-nums ${t.warn ? "text-warning" : ""}`}>{t.v}</span>
              {t.sub && <span className="truncate text-xs font-bold text-[#8F9BB3]">{t.sub}</span>}
            </div>
          ))}
        </div>
      </div>

      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      <LicensesCard orgId={c.id} rows={licences} onChanged={loadLicences} />

      <div className="grid gap-6 lg:grid-cols-2">
        <OrgDetailsCard c={c} busy={busy === "details"} onSave={(details) => act("details", () => api("PATCH", `/admin/platform/organizations/${c.id}`, { details }), "Company details saved.")} />
        <PlanForm c={c} busy={busy === "plan"} onSave={(body) => act("plan", () => api("PATCH", `/admin/platform/organizations/${c.id}`, body), "Saved.")} />
      </div>

      <ClientStructure orgId={c.id} />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="contents">
          <Card title="Company admins" sub="People who run RYDO for this client." icon="users" tone="lime" className="flex flex-col gap-3">
            {c.admins.length === 0 ? <p className="text-sm text-muted">No admins yet.</p> : (
              <ul className="flex flex-wrap gap-2">
                {c.admins.map((a) => (
                  <li key={a.membershipId} className="flex items-center gap-2 rounded-full bg-surface py-1.5 pl-1.5 pr-4 text-sm font-extrabold">
                    <Avatar name={a.name} size={28} /> {a.name}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted">The company&apos;s own Org admin adds and removes admins.</p>
          </Card>
          <Features c={c} busy={busy === "patch"} onToggle={(k, v) => patch({ features: { [k]: v } }, `${ORG_FEATURE_INFO[k].label} switched ${v ? "on" : "off"}.`)} />
        </div>
      </div>
    </section>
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
    <Card title="Company details" sub="Registration, PAN and owner." icon="file" tone="blue" aside={!editing && <button type="button" onClick={start} className="h-9 rounded-full bg-white px-4 text-sm font-extrabold text-ink transition-transform hover:-translate-y-0.5">{has ? "Edit" : "Add details"}</button>} className="flex flex-col gap-3">
      {!editing ? (
        has ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            {keys.filter((k) => c.details[k] !== undefined && c.details[k] !== "").map((k) => (
              <div key={k} className={`rounded-2xl bg-surface p-3 ${k === "registeredAddress" || k === "legalName" ? "sm:col-span-2" : ""}`}>
                <dt className="text-xs font-bold text-muted">{ORG_DETAIL_LABEL[k]}</dt>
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
    <Card title="Licences" sub="A product works only while its licence is valid. When one ends or is paused, it stops for every employee at once." icon="badge" tone="violet" className="flex flex-col gap-4">
      {rows === null && <Skeleton className="h-32" />}
      <div className="grid gap-4 lg:grid-cols-3">
        {rows?.map((l) => (
          <div key={l.product} className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-extrabold">{LICENSE_INFO[l.product].label}{LICENSE_INFO[l.product].soon ? " (coming later)" : ""}</p>
                <p className="text-xs text-muted">{LICENSE_INFO[l.product].hint}</p>
              </div>
              <Badge tone={stateTone(l.state, l.daysLeft)}>{STATE_LABEL[l.state]}</Badge>
            </div>
            {l.state !== "NONE" && (
              <p className="text-sm">
                <span className="text-muted">Valid until</span> <b>{dayLabel(l.expiresAt)}</b>
                {leftLabel(l) && <span className="ml-1 text-xs font-bold text-warning">{leftLabel(l)}</span>}
                {l.statusReason && (l.state === "SUSPENDED" || l.state === "REVOKED") && <span className="mt-1 block text-xs text-muted">{l.statusReason}</span>}
              </p>
            )}
            <LicenseControls orgId={orgId} product={l.product} state={l.state} endsOn={l.expiresAt} onChanged={load} />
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

function PlanForm({ c, busy, onSave }: { c: ClientDetail; busy: boolean; onSave: (body: object) => Promise<boolean> }) {
  const [f, setF] = useState({ limit: c.maxEmployees ? String(c.maxEmployees) : "", name: c.contact.name ?? "", email: c.contact.email ?? "", phone: c.contact.phone ?? "", notes: c.notes ?? "" });
  return (
    <Card title="Plan and contact" sub="Seat limit and who to call at this client." icon="ticket" tone="lime">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ maxEmployees: f.limit ? Number(f.limit) : null, contactName: f.name || null, contactEmail: f.email || null, contactPhone: f.phone || null, notes: f.notes || null });
        }}
      >
        <Input id="p-limit" label="Seat limit (active employees)" inputMode="numeric" placeholder="No limit" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value.replace(/\D/g, "") })} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Input id="p-name" label="Contact name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input id="p-email" label="Contact email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <Input id="p-phone" label="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Internal notes (RYDO only)
          <textarea rows={3} maxLength={2000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className="rounded-2xl border-[1.5px] border-line-strong bg-surface p-3 text-sm font-semibold outline-none focus:border-ink focus:bg-white" placeholder="Contract dates, special terms, who to call…" />
        </label>
        <Button type="submit" loading={busy} className="self-start">Save</Button>
      </form>
    </Card>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { BILLING_CYCLES, BILLING_CYCLE_INFO, POLICY_TEMPLATES, POLICY_TEMPLATE_KEYS, type BillingCycle, type OrgSettings, type PolicyTemplate } from "@rydo/shared";
import { api, apiWithMeta, download as downloadFile, RequestError } from "@/lib/api";
import { fmtDay, fmtWhen } from "@/lib/format";
import { printDoc, type Doc } from "@/lib/documents";
import type { ClientDetail } from "@/lib/platform-types";
import { Badge, Button, Card, Input, Notice, Skeleton, Toggle, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";

type Msg = { tone: "ok" | "error"; text: string } | undefined;
const errText = (e: unknown) => (e instanceof RequestError ? (e.fields ? Object.values(e.fields)[0] : e.message) : "That didn't work.");
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export interface Invoice {
  id: string;
  number: string;
  periodStart: string;
  periodEnd: string;
  seats: number;
  seatPrice: number;
  amount: number;
  dueOn: string;
  status: "SENT" | "PAID" | "CANCELLED";
  overdue: boolean;
  paidAt: string | null;
  notes: string | null;
  organization?: { id: string; name: string };
}

export function InvoiceBadge({ i }: { i: Invoice }) {
  if (i.status === "PAID") return <Badge tone="success">Paid</Badge>;
  if (i.status === "CANCELLED") return <Badge tone="neutral">Cancelled</Badge>;
  return i.overdue ? <Badge tone="warning" dot>Overdue</Badge> : <Badge tone="ink">Waiting for payment</Badge>;
}

/** Mark a bill paid or cancel it. */
export function InvoiceActions({ i, onChanged, onError }: { i: Invoice; onChanged: () => void; onError: (t: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (i.status !== "SENT") return null;
  const set = async (status: "PAID" | "CANCELLED") => {
    if (status === "CANCELLED" && !confirm(`Cancel bill ${i.number}? This cannot be undone.`)) return;
    setBusy(status);
    try {
      await api("PATCH", `/admin/platform/invoices/${i.id}`, { status });
      onChanged();
    } catch (e) {
      onError(errText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <span className="flex gap-2">
      <Button variant="lime" className="h-8 px-3 text-xs" loading={busy === "PAID"} onClick={() => set("PAID")}>Mark paid</Button>
      <Button variant="ghost" className="h-8 px-3 text-xs" loading={busy === "CANCELLED"} onClick={() => set("CANCELLED")}>Cancel</Button>
    </span>
  );
}

/** The client's plan (name, price per seat, how often we bill) and its bills. */
export function BillingCard({ c, onSaved }: { c: ClientDetail; onSaved: () => void }) {
  const [bills, setBills] = useState<Invoice[] | null>(null);
  const [seatsNow, setSeatsNow] = useState(0);
  const [mode, setMode] = useState<"none" | "plan" | "bill">("none");
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      apiWithMeta<Invoice[], { seatsNow: number }>("GET", `/admin/platform/organizations/${c.id}/invoices`).then(
        (r) => {
          setBills(r.data);
          setSeatsNow(r.meta.seatsNow);
        },
        () => setBills([]),
      ),
    [c.id],
  );
  useEffect(() => {
    load();
  }, [load]);

  const [plan, setPlan] = useState({ name: c.plan.name ?? "", price: c.plan.seatPrice === null ? "" : String(c.plan.seatPrice), cycle: c.plan.billingCycle });
  const months = BILLING_CYCLE_INFO[c.plan.billingCycle].months;
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + months, 0));
  const [bill, setBill] = useState({ from: ymd(start), to: ymd(end), due: ymd(new Date(start.getTime() + 14 * 86_400_000)), seats: "", notes: "", send: true });
  const seats = bill.seats ? Number(bill.seats) : seatsNow;
  const owed = (bills ?? []).filter((b) => b.status === "SENT").reduce((n, b) => n + b.amount, 0);
  const hasPlan = !!c.plan.name && c.plan.seatPrice !== null;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(undefined);
    try {
      await fn();
      setMode("none");
      setMsg({ tone: "ok", text: ok });
      await load();
      onSaved();
    } catch (e) {
      setMsg({ tone: "error", text: errText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Plan and Billing"
      sub="What this client pays RYDO, and its bills."
      icon="ticket"
      tone="lime"
      aside={
        <span className="flex gap-2">
          <button type="button" onClick={() => setMode(mode === "plan" ? "none" : "plan")} className="h-9 rounded-full bg-white px-4 text-sm font-extrabold text-ink transition-transform hover:-translate-y-0.5">{hasPlan ? "Change plan" : "Set plan"}</button>
          {hasPlan && <button type="button" onClick={() => setMode(mode === "bill" ? "none" : "bill")} className="h-9 rounded-full bg-lime px-4 text-sm font-extrabold text-ink transition-transform hover:-translate-y-0.5">New bill</button>}
        </span>
      }
      className="flex flex-col gap-4"
    >
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Plan", c.plan.name ?? "Not set"],
          ["Price per seat", c.plan.seatPrice === null ? "—" : `${rupees(c.plan.seatPrice)} a month`],
          ["Billed", BILLING_CYCLE_INFO[c.plan.billingCycle].label],
          ["Still owed", rupees(owed)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-surface p-3">
            <p className="text-xs font-bold text-muted">{k}</p>
            <p className="font-extrabold">{v}</p>
          </div>
        ))}
      </div>

      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      {mode === "plan" && (
        <form
          className="grid gap-3 rounded-2xl bg-surface p-4 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => api("PATCH", `/admin/platform/organizations/${c.id}/plan`, { planName: plan.name.trim(), seatPrice: Number(plan.price || 0), billingCycle: plan.cycle }), "Plan saved.");
          }}
        >
          <Input id="p-name" label="Plan name" placeholder="e.g. Growth" value={plan.name} onChange={(e) => setPlan({ ...plan, name: e.target.value })} required minLength={2} maxLength={60} />
          <Input id="p-price" label="Price per seat a month (₹)" inputMode="numeric" value={plan.price} onChange={(e) => setPlan({ ...plan, price: e.target.value.replace(/\D/g, "") })} required />
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            Bill
            <select className={`${fieldClass} px-3`} value={plan.cycle} onChange={(e) => setPlan({ ...plan, cycle: e.target.value as BillingCycle })}>
              {BILLING_CYCLES.map((b) => <option key={b} value={b}>{BILLING_CYCLE_INFO[b].label}</option>)}
            </select>
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit" loading={busy}>Save plan</Button>
            <Button type="button" variant="ghost" onClick={() => setMode("none")}>Cancel</Button>
          </div>
        </form>
      )}

      {mode === "bill" && (
        <form
          className="flex flex-col gap-3 rounded-2xl bg-surface p-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => api("POST", `/admin/platform/organizations/${c.id}/invoices`, { periodStart: bill.from, periodEnd: bill.to, dueOn: bill.due, ...(bill.seats ? { seats: Number(bill.seats) } : {}), ...(bill.notes.trim() ? { notes: bill.notes.trim() } : {}), send: bill.send }),
              bill.send ? "Bill created and emailed to the org admins." : "Bill created.",
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-4">
            <Input id="b-from" label="Period from" type="date" value={bill.from} onChange={(e) => setBill({ ...bill, from: e.target.value })} required />
            <Input id="b-to" label="Period to" type="date" value={bill.to} onChange={(e) => setBill({ ...bill, to: e.target.value })} required />
            <Input id="b-due" label="Pay by" type="date" value={bill.due} onChange={(e) => setBill({ ...bill, due: e.target.value })} required />
            <Input id="b-seats" label="Seats" inputMode="numeric" placeholder={`${seatsNow} (employees today)`} value={bill.seats} onChange={(e) => setBill({ ...bill, seats: e.target.value.replace(/\D/g, "") })} />
          </div>
          <Input id="b-notes" label="Note on the bill (optional)" maxLength={500} value={bill.notes} onChange={(e) => setBill({ ...bill, notes: e.target.value })} />
          <Toggle label="Email the bill to the org admins" checked={bill.send} onChange={(v) => setBill({ ...bill, send: v })} />
          <p className="text-sm">
            {seats} seats × {rupees(c.plan.seatPrice ?? 0)} × {months} month{months === 1 ? "" : "s"} = <b>{rupees(seats * (c.plan.seatPrice ?? 0) * months)}</b>
          </p>
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>Create bill</Button>
            <Button type="button" variant="ghost" onClick={() => setMode("none")}>Cancel</Button>
          </div>
        </form>
      )}

      {bills === null ? (
        <Skeleton className="h-20" />
      ) : bills.length === 0 ? (
        <p className="rounded-2xl bg-surface p-4 text-sm text-muted">{hasPlan ? "No bills yet." : "Set a plan to start billing this client."}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {bills.slice(0, 6).map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface p-3 text-sm">
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-extrabold">{b.number} <InvoiceBadge i={b} /></span>
                <span className="block text-xs text-muted">
                  {fmtDay(b.periodStart)} to {fmtDay(b.periodEnd)} · {b.seats} seats · pay by {fmtDay(b.dueOn)}
                  {b.paidAt && ` · paid ${fmtDay(b.paidAt)}`}
                </span>
              </span>
              <span className="flex items-center gap-3">
                <b className="tabular-nums">{rupees(b.amount)}</b>
                <InvoiceActions i={b} onChanged={load} onError={(t) => setMsg({ tone: "error", text: t })} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The client's ride rules, and ready-made sets of rules RYDO can apply in one click. */
export function RulesCard({ c, onApplied }: { c: ClientDetail; onApplied: (text: string) => Promise<unknown> }) {
  const current = (Object.keys(POLICY_TEMPLATES) as PolicyTemplate[]).find((k) => Object.entries(POLICY_TEMPLATES[k].settings).every(([key, v]) => c.settings[key as keyof OrgSettings] === v));
  const [pick, setPick] = useState<PolicyTemplate>(current ?? "STANDARD");
  const [busy, setBusy] = useState(false);
  const s = c.settings;
  const rows: [string, string][] = [
    ["Pickup distance", s.pickupRadiusMeters >= 1000 ? `${s.pickupRadiusMeters / 1000} km` : `${s.pickupRadiusMeters} m`],
    ["Free cancel until", `${s.freeCancelHours} h before`],
    ["Free wait", `${s.waitFreeMinutes} min`],
    ["No-show after", `${s.noShowAfterMinutes} min`],
    ["Driver answers within", `${s.requestTimeoutMinutes} min`],
    ["Longest detour", `${s.maxDetourMinutes} min`],
    ["Women-only rides", s.womenOnlyEnabled ? "Allowed" : "Off"],
  ];
  return (
    <Card title="Ride Rules" sub={`Template: ${current ? POLICY_TEMPLATES[current].label : "Custom (the company changed some rules)"}`} icon="shield" tone="violet" className="flex flex-col gap-3">
      <dl className="grid gap-2 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-2 rounded-2xl bg-surface px-3 py-2 text-sm">
            <dt className="text-muted">{k}</dt>
            <dd className="font-extrabold">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1.5 text-sm font-bold">
          Apply a template
          <select className={`${fieldClass} px-3`} value={pick} onChange={(e) => setPick(e.target.value as PolicyTemplate)}>
            {POLICY_TEMPLATE_KEYS.map((k) => <option key={k} value={k}>{POLICY_TEMPLATES[k].label}</option>)}
          </select>
        </label>
        <Button
          variant="ghost"
          loading={busy}
          onClick={async () => {
            if (!confirm(`Apply "${POLICY_TEMPLATES[pick].label}" to ${c.name}? It replaces the ride rules it covers.`)) return;
            setBusy(true);
            await onApplied(pick).finally(() => setBusy(false));
          }}
        >
          Apply
        </Button>
      </div>
      <p className="text-xs text-muted">{POLICY_TEMPLATES[pick].hint} The org admin can still fine-tune each rule.</p>
    </Card>
  );
}

interface Report {
  month: string;
  employees: number;
  joined: number;
  drivers: number;
  ridesOffered: number;
  ridesCompleted: number;
  seatsBooked: number;
  issuesRaised: number;
  issuesSolved: number;
  lastSentAt: string | null;
}

/** YYYY-MM of a date, `back` months earlier (UTC, like the API's month bounds). */
const monthOf = (d: Date, back = 0) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
const shiftMonth = (ym: string, by: number) => monthOf(new Date(`${ym}-01T00:00:00Z`), -by);
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

/**
 * One month in numbers (last month to start; pick any earlier month), and a CSV download of it.
 * Last month's report is also emailed to the org admins on the 1st of every month.
 */
/** The monthly report as a document for the PDF (same numbers and sections as the CSV from the API). */
function reportDoc(company: string, r: Report): Doc {
  return {
    title: `${company}: monthly report`,
    subtitle: `${monthLabel(r.month)}${r.month === monthOf(new Date()) ? " (so far this month)" : ""}`,
    sections: [
      { title: "People", pairs: [["Employees on RYDO (today)", r.employees], ["Joined this month", r.joined], ["Verified drivers (today)", r.drivers]] },
      { title: "Rides", pairs: [["Rides offered", r.ridesOffered], ["Rides completed", r.ridesCompleted], ["Seats booked", r.seatsBooked], ["Completed share", r.ridesOffered ? `${Math.round((r.ridesCompleted / r.ridesOffered) * 100)}%` : "—"]] },
      { title: "Company issues", pairs: [["Raised", r.issuesRaised], ["Solved", r.issuesSolved]] },
    ],
  };
}

export function ReportCard({ orgId, since, company }: { orgId: string; since: string; company: string }) {
  const now = new Date();
  const max = monthOf(now);
  // Back to when the client joined RYDO, and always at least a year (data can be imported from before that).
  const joined = monthOf(new Date(since));
  const min = joined < monthOf(now, 12) ? joined : monthOf(now, 12);
  const [month, setMonth] = useState(() => monthOf(now, 1));
  const [r, setR] = useState<Report | null>(null);
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState<"send" | "download" | null>(null);
  const load = useCallback(
    () => api<Report>("GET", `/admin/platform/organizations/${orgId}/report?month=${month}`).then(setR, (e) => setMsg({ tone: "error", text: errText(e) })),
    [orgId, month],
  );
  useEffect(() => {
    load();
  }, [load]);
  const pick = (ym: string) => {
    if (!/^\d{4}-\d{2}$/.test(ym) || ym < min || ym > max) return;
    setMsg(undefined);
    setMonth(ym);
  };
  const lastMonth = monthOf(now, 1);
  const arrow = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface text-ink transition-colors hover:bg-surface-2 disabled:opacity-40 disabled:hover:bg-surface";
  return (
    <Card title="Monthly Report" sub="Pick a month to see or download. Last month's report is emailed to the org admins on the 1st." icon="clipboard" tone="blue" className="flex flex-col gap-3">
      <div className="flex max-w-sm items-center gap-2">
        <button type="button" className={arrow} aria-label="Previous month" disabled={month <= min} onClick={() => pick(shiftMonth(month, -1))}>
          <Icon name="arrowLeft" size={16} />
        </button>
        <label className="sr-only" htmlFor={`report-month-${orgId}`}>Month</label>
        <input
          id={`report-month-${orgId}`}
          type="month"
          min={min}
          max={max}
          value={month}
          onChange={(e) => pick(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-xl border-[1.5px] border-line-strong bg-surface px-3 text-sm font-bold outline-none transition-colors focus:border-ink focus:bg-white"
        />
        <button type="button" className={arrow} aria-label="Next month" disabled={month >= max} onClick={() => pick(shiftMonth(month, 1))}>
          <Icon name="arrowRight" size={16} />
        </button>
      </div>
      {!r || r.month !== month ? (
        <Skeleton className="h-24" />
      ) : (
        <>
          <p className="text-sm font-extrabold">
            {monthLabel(r.month)}
            {r.month === max && <span className="font-semibold text-muted"> · so far this month</span>}
          </p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Employees", `${r.employees}`, `${r.joined} joined`],
              ["Rides", `${r.ridesOffered}`, `${r.ridesCompleted} completed`],
              ["Seats booked", `${r.seatsBooked}`, `${r.drivers} drivers`],
              ["Company issues", `${r.issuesRaised}`, `${r.issuesSolved} solved`],
            ].map(([k, v, sub]) => (
              <div key={k} className="rounded-2xl bg-surface p-3">
                <dt className="text-base font-extrabold text-ink/80">{k}</dt>
                <dd className="text-3xl font-extrabold tabular-nums">{v}</dd>
                <dd className="text-sm font-semibold text-muted">{sub}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted">Employees and drivers are today&apos;s numbers. {r.lastSentAt ? `Report last emailed ${fmtWhen(r.lastSentAt)}.` : "Not emailed yet."}</p>
        </>
      )}
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" className="h-9" disabled={busy !== null || !r || r.month !== month} onClick={() => r && printDoc(reportDoc(company, r))}>
          <Icon name="file" size={15} /> PDF
        </Button>
        <Button
          variant="ghost"
          className="h-9"
          loading={busy === "download"}
          disabled={busy !== null}
          onClick={async () => {
            setBusy("download");
            setMsg(undefined);
            try {
              await downloadFile(`/admin/platform/organizations/${orgId}/report.csv?month=${month}`, `rydo-report-${month}.csv`);
            } catch (e) {
              setMsg({ tone: "error", text: errText(e) });
            } finally {
              setBusy(null);
            }
          }}
        >
          <Icon name="clipboard" size={15} /> Excel (CSV)
        </Button>
        <Button
          variant="ghost"
          className="h-9"
          loading={busy === "send"}
          disabled={busy !== null}
          title={`Emails ${monthLabel(lastMonth)} to the org admins`}
          onClick={async () => {
            setBusy("send");
            setMsg(undefined);
            try {
              const s = await api<{ sentTo: number }>("POST", `/admin/platform/organizations/${orgId}/report`);
              setMsg({ tone: "ok", text: `${monthLabel(lastMonth)} report emailed to ${s.sentTo} org admin${s.sentTo === 1 ? "" : "s"}.` });
              await load();
            } catch (e) {
              setMsg({ tone: "error", text: errText(e) });
            } finally {
              setBusy(null);
            }
          }}
        >
          <Icon name="mail" size={15} /> Email last month now
        </Button>
      </div>
    </Card>
  );
}


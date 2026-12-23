"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { LicenseState } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { rupees } from "@/components/client-care";
import { Badge, Button, Card, EmptyState, Notice, PageHeader, Skeleton, Textarea, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Account {
  company: { name: string; since: string; teams: number; offices: { name: string; address: string; isDefault: boolean }[]; emailDomains: string[]; timezone: string; details: { key: string; label: string; value: string }[] };
  extras: { label: string; hint: string; on: boolean }[];
  plan: { name: string | null; seatPrice: number | null; billingCycle: "MONTHLY" | "QUARTERLY" | "YEARLY" };
  seats: { active: number; pending: number; limit: number | null };
  contact: { name: string | null; email: string | null; phone: string | null };
  licences: { product: string; label: string; state: LicenseState; startsAt: string; expiresAt: string | null; daysLeft: number | null; reason: string | null; includes: string[] }[];
  bills: { number: string; periodStart: string; periodEnd: string; seats: number; seatPrice: number; amount: number; dueAt: string; status: "SENT" | "PAID" | "OVERDUE"; paidAt: string | null }[];
  due: { count: number; amount: number; overdue: number };
  openIssues: number;
  month: { from: string; joined: number; ridesOffered: number; tripsCompleted: number; activeRiders: number; activeDrivers: number; sharedKm: number };
}

const fmtDate = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const fmtMonth = (iso: string) => new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
const CYCLE = { MONTHLY: "month", QUARTERLY: "quarter", YEARLY: "year" } as const;

const LICENCE_BADGE: Record<LicenseState, { tone: "success" | "warning" | "neutral" | "ink"; label: string }> = {
  ACTIVE: { tone: "success", label: "Active" },
  SCHEDULED: { tone: "ink", label: "Starts later" },
  EXPIRED: { tone: "warning", label: "Ended" },
  SUSPENDED: { tone: "warning", label: "On hold by RYDO" },
  REVOKED: { tone: "neutral", label: "Stopped" },
};

/** A link to RYDO support with the issue type already picked. */
const ask = (type: string) => `/company/support?type=${type}`;

/** The Org admin's view of the company's account with RYDO. RYDO sets the plan, licences and bills; this page only shows them. */
export default function CompanyProfilePage() {
  const { org, can } = useSession();
  const [a, setA] = useState<Account>();
  const [error, setError] = useState<string>();

  const admin = can("ORG_ADMIN");
  const load = useCallback(() => api<Account>("GET", "/admin/company-account").then(setA, () => setError("Could not load the company profile.")), [setA, setError]);
  useEffect(() => {
    if (org && admin) void load();
  }, [org, admin, load]);

  if (!org) return <p className="text-muted">Choose a company first.</p>;
  if (!admin) return <Notice tone="error">Only your Org admin can see the company profile.</Notice>;

  const used = a && a.seats.limit ? Math.min(100, Math.round((a.seats.active / a.seats.limit) * 100)) : 0;
  const seatsLow = !!a?.seats.limit && a.seats.limit - a.seats.active <= Math.max(2, Math.round(a.seats.limit * 0.1));

  return (
    <section className="flex w-full flex-col gap-5">
      <PageHeader title="Company Profile" sub="Your plan, seats, licences and bills with RYDO, and how carpooling went this month." />
      {error && <Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice>}
      {!a && !error && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>}

      {a && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Seats used" value={a.seats.limit ? `${a.seats.active} / ${a.seats.limit}` : String(a.seats.active)} warn={seatsLow}>
              {a.seats.limit ? (
                <span className="mt-1 block h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100} aria-label="Seats used">
                  <span className={`block h-full rounded-full ${seatsLow ? "bg-warning" : "bg-lime"}`} style={{ width: `${used}%` }} />
                </span>
              ) : (
                "No seat limit"
              )}
              {a.seats.pending > 0 && <span className="mt-1 block">{a.seats.pending} waiting for approval</span>}
            </Tile>
            <Tile label="Plan" value={a.plan.name ?? "Not set yet"}>
              {a.plan.seatPrice != null ? `${rupees(a.plan.seatPrice)} per active seat a month · billed each ${CYCLE[a.plan.billingCycle]}` : "RYDO sets your plan"}
            </Tile>
            <Tile label="To pay" value={rupees(a.due.amount)} warn={a.due.overdue > 0}>
              {a.due.count === 0 ? "Nothing waiting" : `${a.due.count} ${a.due.count === 1 ? "bill" : "bills"} waiting${a.due.overdue ? `, ${a.due.overdue} overdue` : ""}`}
            </Tile>
            <Tile label="Open RYDO issues" value={String(a.openIssues)}>
              <Link href="/company/support" className="font-bold underline">{a.openIssues ? "See them" : "Ask RYDO for help"}</Link>
            </Tile>
          </div>

          {seatsLow && (
            <p className="flex flex-wrap items-center gap-2 rounded-2xl bg-warning/10 px-4 py-3 text-sm font-semibold">
              <Icon name="alert" size={18} /> Only {a.seats.limit! - a.seats.active} seats left on your plan.
              <Link href={ask("EMPLOYEE_LIMIT")} className="font-extrabold underline">Ask RYDO for more seats</Link>
            </p>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Licences" sub="What your company can use. RYDO issues and renews them." icon="key" tone="lime" className="flex flex-col gap-3 p-5">
              {a.licences.length === 0 ? (
                <p className="text-sm text-muted">No licence yet. <Link href={ask("LICENCE")} className="font-bold underline">Ask RYDO</Link></p>
              ) : (
                <ul className="flex flex-col divide-y divide-line">
                  {a.licences.map((l) => {
                    const soon = l.state === "ACTIVE" && l.daysLeft !== null && l.daysLeft <= 30;
                    return (
                      <li key={l.product} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                        <span className="min-w-0 flex-1">
                          <b className="block">{l.label}</b>
                          <span className="text-sm text-muted">
                            Since {fmtDate(l.startsAt)} · {l.expiresAt ? `${l.state === "EXPIRED" ? "ended" : "ends"} ${fmtDate(l.expiresAt)}` : "no end date"}
                            {soon && ` · ${l.daysLeft} ${l.daysLeft === 1 ? "day" : "days"} left`}
                            {l.reason && ` · ${l.reason}`}
                          </span>
                        </span>
                        <Badge tone={soon ? "warning" : LICENCE_BADGE[l.state].tone} dot={soon}>{soon ? "Ends soon" : LICENCE_BADGE[l.state].label}</Badge>
                        {(soon || l.state === "EXPIRED" || l.state === "SUSPENDED") && (
                          <Link href={ask("LICENCE")} className="basis-full text-xs font-extrabold underline">Ask RYDO to renew</Link>
                        )}
                        <ul className="mt-1 flex basis-full flex-col gap-1 rounded-2xl bg-surface p-3 text-xs">
                          <li className="font-extrabold">What your people get</li>
                          {l.includes.map((x) => (
                            <li key={x} className="flex items-start gap-2"><Icon name="check" size={14} className="mt-px shrink-0 text-success" />{x}</li>
                          ))}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
                <span className="font-extrabold">Options RYDO switched on</span>
                {a.extras.map((x) => (
                  <span key={x.label} className="flex items-center gap-2" title={x.hint}>
                    <Badge tone={x.on ? "success" : "neutral"}>{x.on ? "on" : "off"}</Badge> {x.label} <span className="text-sm text-muted">· {x.hint}</span>
                  </span>
                ))}
              </div>
            </Card>

            <Card title={`This Month · ${fmtMonth(a.month.from)}`} sub="Carpooling at your company since the 1st." icon="sparkle" tone="blue" className="flex flex-col gap-3 p-5">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  ["Trips shared", a.month.tripsCompleted],
                  ["Rides offered", a.month.ridesOffered],
                  ["People joined", a.month.joined],
                  ["Riders", a.month.activeRiders],
                  ["Drivers", a.month.activeDrivers],
                  ["Km shared", a.month.sharedKm],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-2xl bg-surface p-3">
                    <dt className="text-base font-extrabold text-ink/80">{k}</dt>
                    <dd className="text-3xl font-extrabold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <Link href="/reports" className="self-start text-sm font-extrabold underline">Full report and downloads</Link>
            </Card>
          </div>

          <Card title="Bills" sub="Bills RYDO sent your company, newest first." icon="file" tone="orange" aside={<Link href={ask("OTHER")} className="text-xs font-extrabold text-lime underline">Question about a bill?</Link>}>
            {a.bills.length === 0 ? (
              <div className="p-5"><EmptyState icon="file" title="No Bills Yet">Bills from RYDO show here when they are sent.</EmptyState></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="text-sm text-muted">
                    <tr className="border-b border-line">
                      <th className="px-5 py-2 font-bold">Bill</th>
                      <th className="px-3 py-2 font-bold">Period</th>
                      <th className="px-3 py-2 font-bold">Seats</th>
                      <th className="px-3 py-2 text-right font-bold">Amount</th>
                      <th className="px-3 py-2 font-bold">Pay by</th>
                      <th className="px-5 py-2 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {a.bills.map((b) => (
                      <tr key={b.number}>
                        <td className="px-5 py-3 font-bold">{b.number}</td>
                        <td className="px-3 py-3">{fmtDate(b.periodStart)} to {fmtDate(b.periodEnd)}</td>
                        <td className="px-3 py-3 tabular-nums">{b.seats} × {rupees(b.seatPrice)}</td>
                        <td className="px-3 py-3 text-right font-extrabold tabular-nums">{rupees(b.amount)}</td>
                        <td className="px-3 py-3">{fmtDate(b.dueAt)}</td>
                        <td className="px-5 py-3">
                          {b.status === "PAID" ? <Badge tone="success">Paid{b.paidAt ? ` ${fmtDate(b.paidAt)}` : ""}</Badge> : b.status === "OVERDUE" ? <Badge tone="warning" dot>Overdue</Badge> : <Badge tone="ink">Waiting for payment</Badge>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <CompanyDetails a={a} onSent={load} />
        </>
      )}
    </section>
  );
}

function Tile({ label, value, warn = false, children }: { label: string; value: string; warn?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-[22px] bg-white p-5 shadow-soft ring-1 ring-line/70">
      <span className="text-base font-extrabold text-ink/80">{label}</span>
      <span className={`truncate text-3xl font-extrabold tabular-nums ${warn ? "text-warning" : ""}`}>{value}</span>
      <span className="text-sm font-semibold text-muted">{children}</span>
    </div>
  );
}


const CHANGE_WHAT = ["Company name", "Email domains", "Add or move an office", "Registered (legal) details", "Contact person", "Something else"] as const;

/** Everything RYDO keeps about the company, and a request to change it. RYDO makes the change; the request lands in RYDO support. */
function CompanyDetails({ a, onSent }: { a: Account; onSent: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false);
  const [what, setWhat] = useState<(typeof CHANGE_WHAT)[number]>(CHANGE_WHAT[0]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const c = a.company;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(undefined);
    try {
      await api("POST", "/admin/company-issues", { type: "COMPANY_DETAILS", priority: "NORMAL", description: `Change request: ${what}.\n\n${text.trim()}` });
      setText("");
      setAsking(false);
      setMsg({ tone: "ok", text: "Sent to RYDO. You can follow it in RYDO support; RYDO answers within 24 hours." });
      await onSent();
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof RequestError ? (err.fields ? Object.values(err.fields)[0] : err.message) : "Could not send. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const row = (label: string, value: React.ReactNode) => (
    <div key={label} className="flex flex-col gap-0.5">
      <dt className="text-sm font-bold text-muted">{label}</dt>
      <dd className="break-words font-bold">{value}</dd>
    </div>
  );

  return (
    <Card
      title="Company Details"
      sub={`On RYDO since ${fmtDate(c.since)}. RYDO keeps these; ask for a change below.`}
      icon="building"
      tone="violet"
      aside={!asking && <Button variant="lime" className="h-9" onClick={() => setAsking(true)}><Icon name="pencil" size={14} /> Request a change</Button>}
    >
      <div className="flex flex-col gap-5 p-5">
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
        {asking && (
          <form onSubmit={send} className="flex animate-rise flex-col gap-3 rounded-2xl bg-surface p-4">
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              What should change?
              <select className={`${fieldClass} px-3`} value={what} onChange={(e) => setWhat(e.target.value as (typeof CHANGE_WHAT)[number])}>
                {CHANGE_WHAT.map((w) => <option key={w}>{w}</option>)}
              </select>
            </label>
            <Textarea id="change-text" label="The new details" hint="Write exactly what it should say, for example the new address or domain." rows={3} maxLength={1800} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex gap-2">
              <Button type="submit" loading={busy} disabled={text.trim().length < 5}>Send to RYDO</Button>
              <Button type="button" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            </div>
          </form>
        )}
        <dl className="grid gap-4 sm:grid-cols-3">
          {row("Company", c.name)}
          {row("Email domains", c.emailDomains.map((d) => `@${d}`).join(", "))}
          {row("Time zone", c.timezone)}
          {row("Teams", <Link href="/structure" className="underline">{c.teams} {c.teams === 1 ? "team" : "teams"}</Link>)}
          {row("Contact RYDO has for you", <>{a.contact.name ?? "Not set"}<span className="block text-xs font-normal text-muted">{[a.contact.email, a.contact.phone].filter(Boolean).join(" · ")}</span></>)}
          {row("Name, logo and ride rules", <Link href="/company" className="underline">Company settings</Link>)}
        </dl>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-extrabold">Offices</span>
          {c.offices.length === 0 ? (
            <p className="text-sm text-muted">No offices yet.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {c.offices.map((o) => (
                <li key={o.name + o.address} className="rounded-2xl bg-surface p-3 text-sm">
                  <b>{o.name}</b> {o.isDefault && <Badge tone="success">main</Badge>}
                  <span className="block text-sm text-muted">{o.address}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-extrabold">Registered details</span>
          {c.details.length === 0 ? (
            <p className="text-sm text-muted">RYDO has no registered details for your company yet. Send them with &quot;Request a change&quot;.</p>
          ) : (
            <dl className="grid gap-4 sm:grid-cols-3">{c.details.map((d) => row(d.label, d.value))}</dl>
          )}
        </div>
      </div>
    </Card>
  );
}

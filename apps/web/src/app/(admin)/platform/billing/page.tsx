"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiWithMeta, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtDay } from "@/lib/format";
import type { Client } from "@/lib/platform-types";
import { InvoiceActions, InvoiceBadge, rupees, type Invoice } from "@/components/client-care";
import { EmptyState, Notice, PageHeader, Skeleton, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Totals {
  owed: number;
  owedCount: number;
  overdue: number;
  overdueCount: number;
}

export default function BillingPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <Billing />
    </Suspense>
  );
}

/** Every bill RYDO has sent, across clients. Plans and new bills live on each client's page. */
function Billing() {
  const { me } = useSession();
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [org, setOrg] = useState("");
  const [clients, setClients] = useState<Client[]>([]);
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [totals, setTotals] = useState<Totals>();
  const [error, setError] = useState<string>();

  const load = useCallback(() => {
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (org) q.set("orgId", org);
    return apiWithMeta<Invoice[], Totals>("GET", `/admin/platform/invoices?${q}`).then(
      (r) => {
        setRows(r.data);
        setTotals(r.meta);
      },
      (e) => setError(e instanceof Error ? e.message : "Could not load."),
    );
  }, [status, org]);
  useEffect(() => {
    if (me?.user.isPlatformAdmin) api<Client[]>("GET", "/admin/platform/organizations").then(setClients, () => undefined);
  }, [me]);
  useEffect(() => {
    if (me?.user.isPlatformAdmin) void load();
  }, [me, load]);

  if (!me?.user.isPlatformAdmin) return <Notice tone="error">RYDO owner team only.</Notice>;
  const pick = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => {
    setRows(null);
    set(e.target.value);
  };
  const noPlan = clients.filter((c) => c.status === "ACTIVE" && !c.plan?.name);

  return (
    <section className="flex w-full flex-col gap-5">
      <PageHeader title="Billing" sub="Bills sent to clients. Set a client's plan and create bills on the client's page." />
      {error && <Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { k: "Still owed", v: totals ? rupees(totals.owed) : "…", sub: totals ? `${totals.owedCount} bill${totals.owedCount === 1 ? "" : "s"} waiting` : "", warn: false },
          { k: "Overdue", v: totals ? rupees(totals.overdue) : "…", sub: totals ? `${totals.overdueCount} past the pay-by date` : "", warn: !!totals?.overdueCount },
          { k: "Active clients without a plan", v: String(noPlan.length), sub: noPlan.slice(0, 3).map((c) => c.name).join(", ") || "all set", warn: noPlan.length > 0 },
        ].map((t) => (
          <div key={t.k} className="flex flex-col gap-1 rounded-[22px] bg-white p-5 shadow-soft ring-1 ring-line/70">
            <span className="text-base font-extrabold text-ink/80">{t.k}</span>
            <span className={`text-3xl font-extrabold tabular-nums ${t.warn ? "text-warning" : ""}`}>{t.v}</span>
            <span className="truncate text-sm font-semibold text-muted">{t.sub}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[200px] flex-1 flex-col gap-1.5 text-sm font-bold">
          Client
          <select className={`${fieldClass} px-3`} value={org} onChange={pick(setOrg)}>
            <option value="">All clients</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="flex min-w-[200px] flex-col gap-1.5 text-sm font-bold">
          Status
          <select className={`${fieldClass} px-3`} value={status} onChange={pick(setStatus)}>
            <option value="">All bills</option>
            <option value="SENT">Waiting for payment</option>
            <option value="OVERDUE">Overdue</option>
            <option value="PAID">Paid</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </label>
      </div>

      {rows === null && [0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}
      {rows && rows.length === 0 && <EmptyState icon="ticket" title="No Bills Here">Open a client, set its plan and create its first bill.</EmptyState>}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-[22px] bg-white shadow-soft">
          {rows.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2"><Icon name="ticket" size={17} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  {b.organization && <Link href={`/platform/clients/${b.organization.id}`} className="font-extrabold hover:underline">{b.organization.name}</Link>}
                  <span className="text-muted">· {b.number}</span>
                </span>
                <span className="block text-sm text-muted">{fmtDay(b.periodStart)} to {fmtDay(b.periodEnd)} · {b.seats} seats · pay by {fmtDay(b.dueOn)}{b.paidAt ? ` · paid ${fmtDay(b.paidAt)}` : ""}</span>
              </span>
              <b className="tabular-nums">{rupees(b.amount)}</b>
              <InvoiceBadge i={b} />
              <InvoiceActions i={b} onChanged={load} onError={setError} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LICENSE_INFO, ORG_DETAIL_LABEL, type LicenseProduct } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { actionName } from "@/lib/activity";
import { printDoc, saveFile, toCsv, type Doc } from "@/lib/documents";
import type { ClientDetail } from "@/lib/platform-types";
import { Button, Card, Input, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";

/** What GET /admin/platform/organizations/:id/export returns (only the parts the documents use). */
interface Export {
  exportedAt: string;
  company: {
    name: string;
    status: string;
    emailDomains: string[];
    timezone: string;
    contact: { name: string | null; email: string | null; phone: string | null };
    details: Record<string, string | null> | null;
    seatLimit: number | null;
    plan: { name: string | null; seatPrice: number | null; billingCycle: string };
    createdAt: string;
  };
  offices: { name: string; address: string | null; isDefault: boolean }[];
  departments: { name: string }[];
  people: { name: string | null; email: string; phone: string | null; status: string; roles: string[]; department: string | null; joinedAt: string }[];
  licences: { product: string; status: string; startsAt: string | null; expiresAt: string | null; notes: string | null }[];
  invoices: { number: string; periodStart: string; periodEnd: string; seats: number; amount: number; dueAt: string; status: string; paidAt: string | null }[];
  companyIssues: { type: string; priority: string; status: string; description: string; createdAt: string; resolvedAt: string | null }[];
  ridesByMonth: { month: string; rides: number; completed: number; seats: number }[];
  activity: { action: string; entityType: string; createdAt: string }[];
}

const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
const word = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/_/g, " ") : "");
const ROLE: Record<string, string> = { ORG_ADMIN: "Org Admin", HR_ADMIN: "HR Admin", OPS_ADMIN: "Ops Admin", SUPPORT_AGENT: "Support", RIDER: "Rider", DRIVER: "Driver" };
const rupees = (n: number | null | undefined) => (n == null ? "" : `₹${n.toLocaleString("en-IN")}`);
const errText = (e: unknown) => (e instanceof RequestError ? e.message : "That didn't work.");

/** Everything RYDO holds about the company, as one readable document. */
function companyDoc(x: Export): Doc {
  const c = x.company;
  const details = Object.entries(c.details ?? {}).filter(([, v]) => v);
  return {
    title: `${c.name}: company data`,
    subtitle: `Everything RYDO holds about ${c.name}, as of ${day(x.exportedAt)}.`,
    sections: [
      {
        title: "Company",
        pairs: [
          ["Name", c.name],
          ["Status", c.status === "SUSPENDED" ? "On hold" : word(c.status)],
          ["Email domains", c.emailDomains.join(", ")],
          ["Time zone", c.timezone],
          ["Client since", day(c.createdAt)],
          ["Seat limit", c.seatLimit ?? "No limit"],
          ["Plan", c.plan.name ? `${c.plan.name}${c.plan.seatPrice != null ? ` · ${rupees(c.plan.seatPrice)} a seat` : ""} · ${word(c.plan.billingCycle)}` : "Not set"],
          ["Contact", [c.contact.name, c.contact.email, c.contact.phone].filter(Boolean).join(" · ") || "Not added"],
        ],
      },
      ...(details.length ? [{ title: "Company details", pairs: details.map(([k, v]) => [ORG_DETAIL_LABEL[k as keyof typeof ORG_DETAIL_LABEL] ?? word(k), v] as [string, string | null]) }] : []),
      { title: `Offices (${x.offices.length})`, head: ["Office", "Address", "Main office"], rows: x.offices.map((o) => [o.name, o.address, o.isDefault ? "Yes" : ""]), empty: "No offices yet." },
      { title: `Teams (${x.departments.length})`, head: ["Team"], rows: x.departments.map((d) => [d.name]), empty: "No teams yet." },
      {
        title: `People (${x.people.length})`,
        head: ["Name", "Email", "Phone", "Team", "Roles", "Status", "Joined"],
        rows: x.people.map((p) => [p.name, p.email, p.phone, p.department, p.roles.map((r) => ROLE[r] ?? word(r)).join(", "), word(p.status), day(p.joinedAt)]),
        empty: "No people yet.",
      },
      {
        title: "Licences",
        head: ["Product", "Status", "Starts", "Ends", "Notes"],
        rows: x.licences.map((l) => [LICENSE_INFO[l.product as LicenseProduct]?.label ?? l.product, l.status === "SUSPENDED" ? "On hold" : word(l.status), day(l.startsAt), l.expiresAt ? day(l.expiresAt) : "No end date", l.notes]),
        empty: "No licences issued.",
      },
      {
        title: "Bills",
        head: ["Bill", "Period", "Seats", "Amount", "Due", "Status"],
        rows: x.invoices.map((i) => [i.number, `${day(i.periodStart)} to ${day(i.periodEnd)}`, i.seats, rupees(i.amount), day(i.dueAt), i.status === "SENT" ? "Waiting for payment" : word(i.status)]),
        empty: "No bills yet.",
      },
      { title: "Rides by month", head: ["Month", "Rides", "Completed", "Seats booked"], rows: x.ridesByMonth.map((r) => [r.month, r.rides, r.completed, r.seats]), empty: "No rides yet." },
      {
        title: "Company issues",
        head: ["Raised", "Type", "Priority", "Status", "Description", "Solved"],
        rows: x.companyIssues.map((i) => [day(i.createdAt), i.type, word(i.priority), word(i.status), i.description, day(i.resolvedAt)]),
        empty: "No company issues.",
      },
      {
        title: `Activity (latest ${Math.min(x.activity.length, 200)} of ${x.activity.length})`,
        head: ["When", "What happened"],
        rows: x.activity.slice(0, 200).map((a) => [day(a.createdAt), actionName(a.action)]),
        empty: "No activity yet.",
      },
    ],
  };
}

/** "Download data": a PDF document (print dialog) or a CSV file for Excel. */
export function DownloadDataButton({ c, className = "" }: { c: ClientDetail; className?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  async function get(kind: "pdf" | "csv") {
    setOpen(false);
    setBusy(true);
    setError(undefined);
    try {
      const doc = companyDoc(await api<Export>("GET", `/admin/platform/organizations/${c.id}/export`));
      if (kind === "pdf") printDoc(doc);
      else saveFile(`${c.slug}-rydo-company-data-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(doc));
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={box} className="relative">
      <Button variant="ghost" className={className} loading={busy} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="file" size={16} /> Download data <Icon name="chevronDown" size={14} />
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-2 flex w-64 animate-rise flex-col gap-1 rounded-2xl bg-white p-1.5 text-ink shadow-lift ring-1 ring-line/70">
          <button role="menuitem" type="button" onClick={() => get("pdf")} className="flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-surface-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fee2e2] text-danger"><Icon name="file" size={16} /></span>
            <span><span className="block text-sm font-extrabold">PDF document</span><span className="block text-xs text-muted">Opens the print window: choose Save as PDF</span></span>
          </button>
          <button role="menuitem" type="button" onClick={() => get("csv")} className="flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-surface-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-success-bg text-success"><Icon name="clipboard" size={16} /></span>
            <span><span className="block text-sm font-extrabold">Excel (CSV)</span><span className="block text-xs text-muted">One file with a section per topic</span></span>
          </button>
        </div>
      )}
      {error && <div className="absolute right-0 top-full z-20 mt-2 w-72"><Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice></div>}
    </div>
  );
}

/** Erase the company for good: it must be on hold, and its name typed to confirm. */
export function DeleteCompanyCard({ c, onClose }: { c: ClientDetail; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const onHold = c.status === "SUSPENDED";
  return (
    <Card title="Inactive Company" sub="Removes the company from RYDO for good. This cannot be undone." icon="ban" tone="orange" className="flex flex-col gap-3">
      {!onHold ? (
        <>
          <p className="text-sm">Put <b>{c.name}</b> on hold first (button at the top). Then you can delete it.</p>
          <Button variant="ghost" className="self-start" onClick={onClose}>Close</Button>
        </>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(undefined);
            try {
              await api("DELETE", `/admin/platform/organizations/${c.id}`, { confirmName: name.trim() });
              router.push("/platform/clients?deleted=1");
            } catch (err) {
              setError(errText(err));
              setBusy(false);
            }
          }}
        >
          <p className="rounded-2xl bg-warning-bg p-4 text-sm text-warning">
            This erases <b>{c.name}</b>: its employees&apos; accounts, rides, offices, licences, bills and history. Download the data first if the client wants a copy.
          </p>
          <Input id="del-name" label={`Type "${c.name}" to confirm`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          {error && <Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" variant="danger" loading={busy} disabled={name.trim().toLowerCase() !== c.name.trim().toLowerCase()}>Delete for good</Button>
            <Button type="button" variant="ghost" onClick={onClose}>Keep it</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, apiWithMeta, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Card, EmptyState, Notice, Skeleton } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";

interface Health {
  totals: Record<string, number>;
  expiring: { id: string; kind: string; expiresAt: string; driverName: string; organizationId: string; organizationName: string }[];
  pending: { id: string; name: string; members: number; drivers: number }[];
  jobs: { states: Record<string, number>; failed: { name: string; at: string }[] } | null;
}
interface Impact {
  days: number;
  sharedTrips: number;
  adoptionPct: number;
  activePeople: number;
  members: number;
  clients: number;
  weeks: { week: string; trips: number }[];
  topClients: { id: string; name: string; members: number; activePeople: number; sharedTrips: number; adoptionPct: number }[];
  quietClients: { id: string; name: string; members: number }[];
  newInquiries: number;
}
interface Licences {
  active: number;
  expiringSoon: number;
  expired: number;
  suspended: number;
  clientsWithoutShare: number;
  expiringDays: number;
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const num = (n: number | undefined) => (n ?? 0).toLocaleString("en-IN");

/** RYDO owner home: the companies on RYDO, their licences, and what is waiting on RYDO. */
export default function PlatformDashboard() {
  const { me } = useSession();
  const [h, setH] = useState<Health | null>(null);
  const [impact, setImpact] = useState<Impact | null>(null);
  const [lic, setLic] = useState<Licences | null>(null);
  const [companyIssues, setCompanyIssues] = useState<number | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!me?.user.isPlatformAdmin) return;
    const load = () => {
      api<Impact>("GET", "/admin/platform/impact").then(setImpact, () => undefined);
      api<Licences>("GET", "/admin/platform/licenses/summary").then(setLic, () => undefined);
      apiWithMeta<unknown[], { open: number }>("GET", "/admin/platform/company-issues?status=OPEN").then((r) => setCompanyIssues(r.meta.open), () => setCompanyIssues(0));
      return api<Health>("GET", "/admin/platform/health").then(setH, (e) => setError(e instanceof RequestError ? e.message : "Could not load."));
    };
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [me]);

  if (!me?.user.isPlatformAdmin) return <Notice tone="error">RYDO owner team only.</Notice>;

  const t = h?.totals ?? {};
  const first = me.user.name?.split(" ")[0] ?? "there";
  const failedJobs = h?.jobs?.states.failed ?? 0;
  const maxWeek = Math.max(1, ...(impact?.weeks.map((w) => w.trips) ?? [1]));
  const ready = h !== null && impact !== null && lic !== null && companyIssues !== null;

  const kpis: { k: string; v: string; sub?: string; icon: IconName; tone: string; href: string }[] = [
    { k: "Active clients", v: num(impact?.clients ?? t.activeClients), icon: "building", tone: "bg-[#dbeafe] text-sky", sub: t.inactiveClients ? `${t.inactiveClients} on hold` : "companies on RYDO", href: "/platform/clients" },
    { k: "Company issues", v: num(companyIssues ?? 0), icon: "flag", tone: companyIssues ? "bg-warning-bg text-warning" : "bg-success-bg text-success", sub: companyIssues ? "waiting for RYDO" : "nothing open", href: "/platform/company-issues" },
    { k: "Active licences", v: num(lic?.active), icon: "key", tone: "bg-[#ffedd5] text-orange", sub: lic?.suspended ? `${lic.suspended} on hold` : undefined, href: "/platform/licenses" },
    { k: "Licences ending soon", v: num(lic?.expiringSoon), icon: "calendar", tone: lic?.expiringSoon ? "bg-warning-bg text-warning" : "bg-surface-2 text-ink", sub: `within ${lic?.expiringDays ?? 30} days`, href: "/platform/licenses?state=EXPIRING" },
  ];

  const attention: { icon: IconName; text: React.ReactNode; href: string; tone?: "warn" }[] = [];
  if (companyIssues) attention.push({ icon: "flag", text: <><b>{companyIssues}</b> company {companyIssues === 1 ? "issue is" : "issues are"} waiting for RYDO</>, href: "/platform/company-issues", tone: "warn" });
  if (lic && lic.clientsWithoutShare > 0) attention.push({ icon: "ban", text: <><b>{lic.clientsWithoutShare}</b> {lic.clientsWithoutShare === 1 ? "client has" : "clients have"} no valid Share licence. Their employees cannot carpool.</>, href: "/platform/licenses?state=EXPIRED", tone: "warn" });
  if (lic && lic.expiringSoon > 0) attention.push({ icon: "calendar", text: <><b>{lic.expiringSoon}</b> {lic.expiringSoon === 1 ? "licence ends" : "licences end"} within {lic.expiringDays} days</>, href: "/platform/licenses?state=EXPIRING", tone: "warn" });
  if (impact && impact.newInquiries > 0) attention.push({ icon: "mail", text: <><b>{impact.newInquiries}</b> new onboarding {impact.newInquiries === 1 ? "request" : "requests"} from companies</>, href: "/platform/inquiries" });
  for (const c of impact?.quietClients ?? []) attention.push({ icon: "megaphone", text: <><b>{c.name}</b> has {c.members} {c.members === 1 ? "person" : "people"} but no shared trip yet. Time for a nudge.</>, href: `/platform/clients/${c.id}`, tone: "warn" });
  if (failedJobs > 0) attention.push({ icon: "alert", text: <><b>{failedJobs}</b> background {failedJobs === 1 ? "job" : "jobs"} failed in the last 24 hours</>, href: "/platform/activity", tone: "warn" });

  return (
    <section className="flex w-full flex-col gap-6">
      {error && <Notice tone="error">{error}</Notice>}

      <div className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-white shadow-lift sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-lime/25 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-sky/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-xl">
            <p className="text-sm font-bold text-lime">{greeting()}, {first}</p>
            <h1 className="mt-1 text-3xl font-extrabold sm:text-4xl">RYDO Dashboard</h1>
            {ready ? (
              <p className="mt-2 text-[#B8C2D6]">
                {attention.length === 0 ? "All clear: nothing is waiting on you." : <>You have <b className="text-white">{attention.length}</b> {attention.length === 1 ? "thing" : "things"} to look at today.</>}
              </p>
            ) : (
              <Skeleton className="mt-3 h-5 w-80 bg-white/10" />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/platform/clients/new" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-lime px-5 text-sm font-extrabold text-ink transition-transform hover:bg-lime-hover active:scale-[.97]">
              <Icon name="plus" size={18} /> Add client
            </Link>
            <Link href="/platform/company-issues" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-white/10 px-5 text-sm font-extrabold text-white transition-colors hover:bg-white/20">
              <Icon name="flag" size={18} /> Company issues
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((s, i) => (
          <Link key={s.k} href={s.href} style={{ animationDelay: `${i * 50}ms` }} className="flex animate-rise flex-col gap-2 rounded-[22px] bg-white p-4 shadow-soft transition-shadow hover:shadow-lift">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${s.tone}`}><Icon name={s.icon} size={19} /></span>
            {ready ? <span className="text-3xl font-extrabold tabular-nums sm:text-4xl">{s.v}</span> : <Skeleton className="h-9 w-20" />}
            <span className="text-base font-extrabold text-ink/80">{s.k}</span>
            {ready && s.sub && <span className="text-sm font-semibold text-muted">{s.sub}</span>}
          </Link>
        ))}
      </div>

      <Card title="Needs Attention" sub={ready ? (attention.length ? `${attention.length} ${attention.length === 1 ? "thing is" : "things are"} waiting on RYDO.` : "Nothing is waiting on RYDO.") : "Checking…"} icon="bell" tone="orange" className="flex flex-col gap-3">
        {!ready && <Skeleton className="h-24" />}
        {ready && attention.length === 0 && <p className="rounded-2xl bg-success-bg p-4 text-sm font-bold text-success">All clear. Nothing is waiting on you.</p>}
        <div className="grid gap-2 md:grid-cols-2">
          {attention.map((a, i) => (
            <Link key={i} href={a.href} className="group flex items-center gap-3 rounded-2xl bg-surface p-3.5 text-base font-semibold leading-snug transition-colors hover:bg-surface-2">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${a.tone === "warn" ? "bg-warning-bg text-warning" : "bg-[#DCE6FF] text-[#1E3A8A]"}`}><Icon name={a.icon} size={18} /></span>
              <span className="min-w-0 flex-1 [&_b]:font-extrabold">{a.text}</span>
              <Icon name="arrowRight" size={16} className="text-muted transition-transform group-hover:translate-x-1" />
            </Link>
          ))}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3 [&>section]:h-full">
        <Card title="Shared Trips, Week by Week" sub="Trips colleagues shared across every client." icon="route" tone="lime" aside={<Badge tone="neutral">Last 8 weeks</Badge>} className="flex flex-col gap-4">
          {!impact && <Skeleton className="h-44" />}
          {impact && impact.weeks.every((w) => w.trips === 0) && <p className="rounded-2xl bg-surface p-6 text-center text-sm text-muted">No shared trips yet. They appear here as soon as colleagues start carpooling.</p>}
          {impact && impact.weeks.some((w) => w.trips > 0) && (
            <div role="img" aria-label={`Shared trips per week: ${impact.weeks.map((w) => `${w.week} ${w.trips}`).join(", ")}`} className="flex h-44 items-end gap-2">
              {impact.weeks.map((w, i) => (
                <div key={w.week} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                  <span className="text-xs font-extrabold tabular-nums">{w.trips}</span>
                  <div style={{ height: `${Math.max(4, (w.trips / maxWeek) * 100)}%`, animationDelay: `${i * 40}ms` }} className={`w-full animate-rise rounded-t-xl ${i === impact.weeks.length - 1 ? "bg-lime" : "bg-[#2563eb]/75"}`} />
                  <span className="truncate text-sm font-bold text-muted">{w.week}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
        </div>

        <div className="min-w-0 lg:col-span-2 [&>section]:h-full">
        <Card title="Top Clients" sub="Most shared trips, and how many people use RYDO." icon="star" tone="violet" className="flex flex-col gap-3">
          {!impact && <Skeleton className="h-44" />}
          {impact && impact.topClients.length === 0 && <p className="text-sm text-muted">No clients yet.</p>}
          {impact?.topClients.map((c, i) => (
            <Link key={c.id} href={`/platform/clients/${c.id}`} className="group flex flex-col gap-1.5 rounded-2xl bg-surface p-3 transition-colors hover:bg-surface-2">
              <span className="flex items-center gap-2 text-sm">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2563eb] text-xs font-extrabold text-white">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-extrabold">{c.name}</span>
                <span className="text-sm font-bold text-muted">{c.sharedTrips} trips</span>
              </span>
              <span className="flex items-center gap-2">
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-line-strong"><span style={{ width: `${Math.max(c.adoptionPct, c.adoptionPct > 0 ? 4 : 0)}%` }} className="block h-full rounded-full bg-lime" /></span>
                <span className="w-24 text-right text-sm text-muted">{c.adoptionPct}% of {c.members} use it</span>
              </span>
            </Link>
          ))}
        </Card>
        </div>
      </div>

      {h && t.activeClients === 0 && (
        <EmptyState icon="globe" title="No Clients Yet">
          <Link href="/platform/clients/new" className="font-extrabold text-ink underline">Add your first client</Link> to set up their company on RYDO.
        </EmptyState>
      )}
    </section>
  );
}

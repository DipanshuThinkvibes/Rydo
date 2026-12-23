"use client";

import { useEffect, useState } from "react";
import { api, download, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { isoDay } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Notice, PageHeader, Segmented, Skeleton } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { DayChart } from "@/components/day-chart";

interface Summary {
  totals: Record<string, number>;
  series: { day: string; rides: number; bookings: number }[];
  drivers: { name: string; rides: number; riders: number; ratings: number; rating: number | null }[];
  /** Rides offered by each team's drivers, best rated first. A rating shows only after 5 ratings. */
  departments: { department: string; rides: number; drivers: number; ratings: number; rating: number | null }[];
}
type Preset = "month" | "last" | "30" | "custom";

function rangeFor(p: Preset): { from: string; to: string } {
  const today = isoDay(0);
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (p === "month") return { from: `${y}-${pad(m)}-01`, to: today };
  if (p === "last") {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(last)}` };
  }
  return { from: isoDay(-29), to: today };
}

/** Company reports: how much RYDO is used, by whom, and CSV exports for HR and finance. */
export default function ReportsPage() {
  const { org, can, support } = useSession();
  const [preset, setPreset] = useState<Preset>("month");
  const [range, setRange] = useState(() => rangeFor("month"));
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string | null>(null);
  const allowed = can("ORG_ADMIN", "HR_ADMIN", "OPS_ADMIN");

  useEffect(() => {
    if (!org || !allowed) return;
    api<Summary>("GET", `/admin/reports/summary?from=${range.from}&to=${range.to}`).then(
      (d) => (setData(d), setError(undefined)),
      (e) => setError(e instanceof RequestError ? e.message : "Could not load the report."),
    );
  }, [org, allowed, range]);

  if (!org) return null;
  if (!allowed) return <Notice tone="error">Only company admins can see reports.</Notice>;

  const t = data?.totals ?? {};
  const pct = t.employees ? Math.round(((t.usingRydo ?? 0) / t.employees) * 100) : 0;
  const tiles: { k: string; v: string | number; sub?: string; icon: IconName }[] = [
    { k: "Employees", v: t.employees ?? 0, sub: t.pendingApprovals ? `${t.pendingApprovals} waiting for approval` : "none waiting for approval", icon: "users" },
    { k: "Using RYDO", v: `${pct}%`, sub: `${t.usingRydo ?? 0} people rode or drove`, icon: "route" },
    { k: "People joined", v: t.joined ?? 0, sub: "in this period", icon: "plus" },
    { k: "Verified drivers", v: t.verifiedDrivers ?? 0, sub: t.newDrivers ? `${t.newDrivers} new in this period` : "no new ones in this period", icon: "wheel" },
    { k: "Average ride rating", v: t.avgRating ? `★ ${t.avgRating.toFixed(1)}` : "—", sub: `from ${t.ratings ?? 0} ${t.ratings === 1 ? "rating" : "ratings"}`, icon: "star" },
    { k: "Issues reported", v: t.issuesReported ?? 0, sub: t.issuesOpen ? `${t.issuesOpen} still open` : "none open", icon: "flag" },
  ];

  const get = async (kind: "rides" | "bookings" | "employees") => {
    setBusy(kind);
    setError(undefined);
    try {
      await download(kind === "employees" ? "/admin/reports/employees.csv" : `/admin/reports/${kind}.csv?from=${range.from}&to=${range.to}`, `${kind}.csv`);
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Download failed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="flex w-full flex-col gap-6">
      <PageHeader title="Reports" sub="How your company uses RYDO. Exports open in Excel." />

      <div className="flex flex-wrap items-end gap-3">
        <Segmented
          label="Period"
          value={preset}
          onChange={(p) => {
            setPreset(p);
            if (p !== "custom") setRange(rangeFor(p));
          }}
          options={[{ value: "month", label: "This month" }, { value: "last", label: "Last month" }, { value: "30", label: "Last 30 days" }, { value: "custom", label: "Custom" }]}
        />
        {preset === "custom" && (
          <div className="flex animate-rise items-center gap-2">
            <label className="sr-only" htmlFor="r-from">From</label>
            <input id="r-from" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} className="h-10 rounded-xl border-[1.5px] border-line-strong bg-white px-2 text-sm font-bold" />
            <span className="text-sm font-bold text-muted">to</span>
            <label className="sr-only" htmlFor="r-to">To</label>
            <input id="r-to" type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} className="h-10 rounded-xl border-[1.5px] border-line-strong bg-white px-2 text-sm font-bold" />
          </div>
        )}
      </div>

      {error && <Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {tiles.map((x, i) => (
          <div key={x.k} style={{ animationDelay: `${i * 50}ms` }} className="flex animate-rise flex-col gap-2 rounded-[22px] bg-white p-4 shadow-soft">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-2"><Icon name={x.icon} size={18} /></span>
            {data ? <span className="text-3xl font-extrabold tabular-nums">{x.v}</span> : <Skeleton className="h-8 w-16" />}
            <span className="text-base font-extrabold text-ink/80">{x.k}</span>
            {x.sub && <span className="text-sm font-semibold text-muted">{x.sub}</span>}
          </div>
        ))}
      </div>

      {data ? <DayChart series={data.series} /> : <Skeleton className="h-64" />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-extrabold">Top Drivers</h2>
          <p className="-mt-2 text-sm text-muted">Average rating shows once a driver has 5 ratings.</p>
          {data && data.drivers.length === 0 && <EmptyState icon="wheel" title="No Completed Rides Yet">Drivers appear here after their first completed ride.</EmptyState>}
          {data && data.drivers.length > 0 && (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-sm font-bold text-muted"><th className="py-1.5 font-bold">Driver</th><th className="py-1.5 text-right font-bold">Rides</th><th className="py-1.5 text-right font-bold">Riders carried</th><th className="py-1.5 text-right font-bold">Rating</th></tr></thead>
              <tbody className="divide-y divide-line">
                {data.drivers.map((d, i) => (
                  <tr key={d.name + i}>
                    <td className="py-2 font-bold">{i === 0 && <Badge tone="lime">top</Badge>} {d.name}</td>
                    <td className="py-2 text-right tabular-nums">{d.rides}</td>
                    <td className="py-2 text-right font-extrabold tabular-nums">{d.riders}</td>
                    <td className="py-2 text-right tabular-nums">{d.rating != null ? <>★ {d.rating.toFixed(1)} <span className="text-sm text-muted">({d.ratings})</span></> : <span className="text-sm text-muted" title="Shown after 5 ratings">{d.ratings}/5 ratings</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-extrabold">Teams by Ride Rating</h2>
          <p className="-mt-2 text-sm text-muted">Rides offered by each team&apos;s drivers, best rated first. A rating shows once a team has 5 ratings.</p>
          {data && data.departments.length === 0 && <EmptyState icon="layers" title="No Rides Yet">Teams show up here once their drivers offer rides.</EmptyState>}
          {data && data.departments.length > 0 && (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-sm font-bold text-muted"><th className="py-1.5 font-bold">Team</th><th className="py-1.5 text-right font-bold">Rides offered</th><th className="py-1.5 text-right font-bold">Drivers</th><th className="py-1.5 text-right font-bold">Rating</th></tr></thead>
              <tbody className="divide-y divide-line">
                {data.departments.map((d, i) => (
                  <tr key={d.department}>
                    <td className="py-2 font-bold">{i === 0 && d.rating != null && <Badge tone="lime">top</Badge>} {d.department}</td>
                    <td className="py-2 text-right font-extrabold tabular-nums">{d.rides}</td>
                    <td className="py-2 text-right tabular-nums">{d.drivers}</td>
                    <td className="py-2 text-right tabular-nums">{d.rating != null ? <>★ {d.rating.toFixed(1)} <span className="text-sm text-muted">({d.ratings})</span></> : <span className="text-sm text-muted">{d.ratings}/5 ratings</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon name="ticket" size={18} /> Download CSV</h2>
        <p className="text-sm text-muted">For the period above. Each download is noted in your activity log.{support ? " Not available in support view." : ""}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" loading={busy === "rides"} disabled={!!support} onClick={() => get("rides")}>Rides</Button>
          <Button variant="ghost" loading={busy === "bookings"} disabled={!!support} onClick={() => get("bookings")}>Bookings</Button>
          {can("ORG_ADMIN", "HR_ADMIN") && <Button variant="ghost" loading={busy === "employees"} disabled={!!support} onClick={() => get("employees")}>Employees (all)</Button>}
        </div>
      </Card>
    </section>
  );
}

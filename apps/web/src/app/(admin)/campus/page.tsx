"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Card, Notice, Ring, Skeleton } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { CampusGate, CampusHero, RouteLegend, RouteMap, RowIcon, Tile, routeColor, type CampusRoute } from "@/components/campus-bits";

interface Dashboard {
  live: boolean;
  alerts: { kind: string; title: string; detail: string; href: string }[];
  counts: { buses: number; routes: number; routesReady: number; students: number; studentsWithoutStop: number; seatLimit: number | null; drivers: number; attendants: number; parentsInvited: number; parentsApproved: number; coversToday?: number };
  routes: { id: string; name: string; students: number; seats: number | null; bus: string | null; ready: boolean; problems: string[] }[];
  todo: { kind: string; title: string; detail: string; due: string | null; href: string }[];
}
interface Setup { steps: { key: string; done: boolean }[]; readyToGoLive: boolean }
interface Rules { settings: { handoverCodeUpToClass: number; maxRideMinutes: number; alertStopsBefore: number; womanAttendantRequired: boolean; morningShiftStart: string; afternoonShiftEnd: string } }
type Attention = { icon: IconName; tone: "red" | "amber" | "blue"; title: string; detail: string; href: string; action: string };

/** W-02 Dashboard, laid out like the prototype: tiles, "Needs attention now", routes on a map, school rules. */
export default function CampusDashboard() {
  const { org } = useSession();
  const [d, setD] = useState<Dashboard>();
  const [routes, setRoutes] = useState<CampusRoute[]>([]);
  const [setup, setSetup] = useState<Setup>();
  const [rules, setRules] = useState<Rules["settings"]>();
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const load = useCallback(
    () =>
      Promise.all([
        api<Dashboard>("GET", "/admin/campus/dashboard"),
        api<CampusRoute[]>("GET", "/admin/campus/routes"),
        api<Rules>("GET", "/admin/campus/settings"),
        api<Setup>("GET", "/admin/campus/setup"),
      ]).then(([dash, r, s, st]) => {
        setD(dash);
        setRoutes(r);
        setRules(s.settings);
        setSetup(st);
      }),
    [],
  );
  useEffect(() => {
    if (org) load().catch(() => setError("Could not load the dashboard. Check that the API is running."));
  }, [org, load]);

  const colorOf = (id: string) => routeColor(routes.findIndex((r) => r.id === id));
  const attention: Attention[] = [];
  if (d) {
    for (const r of d.routes.filter((x) => !x.ready)) attention.push({ icon: "route", tone: "red", title: `${r.name} cannot run`, detail: r.problems.join(" · "), href: "/campus/roster", action: "Arrange cover" });
    if (d.counts.studentsWithoutStop) attention.push({ icon: "users", tone: "amber", title: `${d.counts.studentsWithoutStop} students have no bus stop`, detail: "Give each one a stop so the attendant has them on the roll call", href: "/campus/students", action: "Students" });
    for (const t of d.todo.filter((x) => x.kind === "POLICE_CHECK")) attention.push({ icon: "shield", tone: "amber", title: t.title, detail: t.detail, href: t.href, action: "Open" });
    if (d.todo.some((x) => x.kind === "PARENTS_PENDING")) {
      const t = d.todo.find((x) => x.kind === "PARENTS_PENDING")!;
      attention.push({ icon: "user", tone: "blue", title: t.title, detail: t.detail, href: t.href, action: "Review" });
    }
  }
  const doneSteps = setup ? setup.steps.filter((s) => s.done).length : 0;

  return (
    <CampusGate>
      <section className="flex max-w-7xl flex-col gap-6">
        <CampusHero
          title="Transport dashboard"
          action={
            d &&
            (d.live ? (
              <span className="flex h-11 items-center px-3"><Badge tone="success" dot>Live for parents</Badge></span>
            ) : (
              <Link href="/campus/setup" className="inline-flex h-11 items-center gap-2 rounded-xl bg-lime px-5 text-sm font-extrabold text-ink">
                <Icon name="clipboard" size={18} />
                Finish go-live setup
              </Link>
            ))
          }
        />
        {error && <Notice tone="error">{error}</Notice>}

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Tile icon="route" label="Routes ready" loading={!d} value={d ? `${d.counts.routesReady}/${d.counts.routes}` : ""} sub={d?.counts.coversToday ? `${d.counts.coversToday} covered on the duty roster` : "Bus and crew cleared for today"} tone={d && d.counts.routes > 0 && d.counts.routesReady === d.counts.routes ? "lime" : d && d.counts.routes > 0 ? "amber" : "white"} href="/campus/roster" delay={0} />
          <Tile icon="users" label="Students on the bus" loading={!d} value={d?.counts.students ?? ""} sub={d ? (d.counts.seatLimit !== null ? `Licence covers ${d.counts.seatLimit}` : "No licence limit") : undefined} href="/campus/students" delay={50} />
          <Tile icon="car" label="Buses" loading={!d} value={d?.counts.buses ?? ""} sub={d ? `${d.counts.drivers} drivers · ${d.counts.attendants} attendants` : undefined} href="/campus/buses" delay={100} />
          <Tile icon="user" label="Parents" loading={!d} value={d?.counts.parentsInvited ?? ""} sub={d ? `${d.counts.parentsApproved} approved` : undefined} href="/campus/parents" delay={150} />
        </div>

        <Card title="Needs attention now" icon="alert" tone="orange" sub={d ? (attention.length ? `${attention.length} ${attention.length === 1 ? "thing" : "things"} to sort out` : "All clear") : undefined}>
          {!d ? (
            <Skeleton className="h-24" />
          ) : attention.length === 0 ? (
            <p className="flex items-center gap-3 text-sm font-semibold text-muted"><RowIcon icon="check" tone="lime" /> Nothing needs you right now. Every route can run today.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {attention.map((a, i) => (
                <li key={i} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <RowIcon icon={a.icon} tone={a.tone} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-extrabold">{a.title}</span>
                    <span className="truncate text-sm text-muted">{a.detail}</span>
                  </span>
                  <Link href={a.href} className="inline-flex h-9 shrink-0 items-center rounded-xl border-[1.5px] border-line-strong bg-white px-4 text-sm font-extrabold hover:border-ink">{a.action}</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Card title="Routes into school" icon="route" tone="lime" sub="Morning pickup order. Click a route to bring it forward.">
            {!d ? (
              <Skeleton className="h-80" />
            ) : routes.length === 0 ? (
              <p className="text-sm text-muted">No routes yet. <Link href="/campus/routes" className="font-bold underline">Create the first route</Link>.</p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(220px,1fr)]">
                <RouteMap
                  routes={routes.map((r, i) => ({ id: r.id, name: r.name, color: routeColor(i), stops: r.stops.map((s) => ({ ...s, time: s.pickupTime })) }))}
                  selectedId={selected}
                  onSelect={(id) => setSelected((s) => (s === id ? null : id))}
                  height={300}
                />
                <RouteLegend
                  routes={d.routes.map((r) => ({ ...r, color: colorOf(r.id) }))}
                  selectedId={selected}
                  onSelect={(id) => setSelected((s) => (s === id ? null : id))}
                />
              </div>
            )}
          </Card>

          <div className="flex flex-col gap-6">
            {d && !d.live && setup && (
              <Link href="/campus/setup" className="group flex items-center gap-4 rounded-[24px] bg-ink p-5 text-white shadow-lift">
                <Ring value={doneSteps / Math.max(setup.steps.length, 1)} size={64} stroke={6} tone="lime">
                  <span className="text-sm font-extrabold text-lime">{Math.round((doneSteps / Math.max(setup.steps.length, 1)) * 100)}%</span>
                </Ring>
                <span className="flex flex-1 flex-col">
                  <span className="text-lg font-extrabold">Getting ready to go live</span>
                  <span className="text-sm text-[#B8C2D6]">{doneSteps} of {setup.steps.length} steps done. Parents see nothing until you go live.</span>
                </span>
                <Icon name="arrowRight" size={20} className="text-lime transition-transform group-hover:translate-x-1" />
              </Link>
            )}

            <Card title="School rules" icon="shield" tone="blue" aside={<Link href="/campus/settings" className="text-sm font-extrabold text-lime underline">Edit</Link>}>
              {!rules ? (
                <Skeleton className="h-32" />
              ) : (
                <ul className="flex flex-col gap-3 text-sm">
                  <Rule icon="key" text={rules.handoverCodeUpToClass > 0 ? `Class ${rules.handoverCodeUpToClass} and below are handed over only with the parent's code` : "No handover code needed"} />
                  <Rule icon="bell" text={`Parents are alerted ${rules.alertStopsBefore === 1 ? "one stop" : `${rules.alertStopsBefore} stops`} before theirs`} />
                  <Rule icon="clock" text={`Longest ride ${rules.maxRideMinutes} minutes · school ${rules.morningShiftStart} to ${rules.afternoonShiftEnd}`} />
                  {rules.womanAttendantRequired && <Rule icon="users" text="A woman attendant on every bus" />}
                </ul>
              )}
            </Card>

          </div>
        </div>
      </section>
    </CampusGate>
  );
}

function Rule({ icon, text }: { icon: IconName; text: string }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-2"><Icon name={icon} size={15} /></span>
      <span className="pt-1.5 font-semibold">{text}</span>
    </li>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, apiWithMeta } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import { Badge, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Booking { id: string; status: string; ride: { id: string; departAt: string; status: string; from: string; to: string; driverName: string } }
interface Req { id: string; status: string; pickupLabel: string; ride: { id: string; departAt: string; from: string; to: string; driverName: string } }
/** Past trips, only what "My impact" needs. */
interface PastTrip { status: string; ride: { departAt: string; distanceMeters: number | null } }
interface PastDrive { status: string; departAt: string; distanceMeters: number | null; ridersCarried: number }
interface Driving { id: string; originLabel: string; destinationLabel: string; departAt: string; seatsBooked: number; seatsTotal: number; status: string; pendingRequests: number }
interface Data {
  bookings: Booking[];
  driving: Driving[];
  unreadChat: number;
  unreadNotices: number;
  stats: { key: string; label: string; value: number | string }[];
  week: { date: string; status: string | null; toOffice: { state: string }; toHome: { state: string } }[];
  requests: Req[];
}

const LIVE = ["SCHEDULED", "FULL", "IN_PROGRESS"];


/** Home for employees: your next ride, what needs attention, and the usual things to do. */
export default function DashboardPage() {
  const { me, org, features } = useSession();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!org) return;
    Promise.all([
      api<Booking[]>("GET", "/me/bookings").catch(() => [] as Booking[]),
      api<Driving[]>("GET", "/rides/driving").catch(() => [] as Driving[]),
      api<{ total: number }>("GET", "/me/chat/unread").catch(() => ({ total: 0 })),
      apiWithMeta<unknown[], { unread: number }>("GET", "/me/notifications").catch(() => ({ data: [], meta: { unread: 0 } })),
      api<{ tiles: Data["stats"] }>("GET", "/me/highlights").catch(() => ({ tiles: [] as Data["stats"] })),
      api<Data["week"]>("GET", "/me/commute?days=7").catch(() => [] as Data["week"]),
      api<Req[]>("GET", "/me/requests").catch(() => [] as Req[]),
    ]).then(
      ([bookings, driving, chat, notices, hl, week, requests]) =>
        setData({ bookings, driving, unreadChat: chat.total, unreadNotices: notices.meta.unread, stats: hl.tiles.slice(0, 4), week, requests }),
      () => setFailed(true),
    );
  }, [org]);

  // My month: km covered in shared rides, from my trips as a rider and the riders I carried as a driver.
  const [impact, setImpact] = useState<{ km: number; trips: number; drives: number; carried: number } | null>(null);
  useEffect(() => {
    if (!org || !features.share) return;
    const start = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const inMonth = (iso: string) => new Date(iso).getTime() >= start;
    Promise.all([
      api<PastTrip[]>("GET", "/me/bookings/history").catch(() => [] as PastTrip[]),
      api<PastDrive[]>("GET", "/rides/driving/history").catch(() => [] as PastDrive[]),
    ]).then(([rode, drove]) => {
      const trips = rode.filter((b) => b.status === "COMPLETED" && inMonth(b.ride.departAt));
      const drives = drove.filter((r) => r.status === "COMPLETED" && inMonth(r.departAt));
      const m = trips.reduce((n, b) => n + (b.ride.distanceMeters ?? 0), 0) + drives.reduce((n, r) => n + (r.distanceMeters ?? 0) * r.ridersCarried, 0);
      setImpact({ km: Math.round(m / 1000), trips: trips.length, drives: drives.length, carried: drives.reduce((n, r) => n + r.ridersCarried, 0) });
    });
  }, [org, features.share]);

  const first = (me?.user.name ?? "").split(" ")[0];
  const upcoming = data
    ? [
        ...data.bookings.filter((b) => ["CONFIRMED", "BOARDED"].includes(b.status) && LIVE.includes(b.ride.status)).map((b) => ({ key: b.id, rideId: b.ride.id, role: "Rider" as const, from: b.ride.from, to: b.ride.to, at: b.ride.departAt, status: b.ride.status, sub: `Driver ${b.ride.driverName}`, href: "/trips" })),
        ...data.driving.filter((r) => LIVE.includes(r.status)).map((r) => ({ key: r.id, rideId: r.id, role: "Driver" as const, from: r.originLabel, to: r.destinationLabel, at: r.departAt, status: r.status, sub: `${r.seatsBooked}/${r.seatsTotal} seats booked`, href: `/drive/rides/${r.id}` })),
        ...data.requests.filter((r) => r.status === "PENDING").map((r) => ({ key: r.id, rideId: r.ride.id, role: "Waiting" as const, from: r.ride.from, to: r.ride.to, at: r.ride.departAt, status: "PENDING", sub: `Asked ${r.ride.driverName} for a seat`, href: "/trips?section=waitlist" })),
      ].sort((a, b) => a.at.localeCompare(b.at))
    : [];
  // The next ride is a booked one (or one I drive); a request still waiting for a driver goes in the list below.
  const next = upcoming.find((u) => u.role !== "Waiting");
  const rest = upcoming.filter((u) => u !== next);
  const pendingRequests = data?.driving.reduce((n, r) => n + (LIVE.includes(r.status) ? r.pendingRequests : 0), 0) ?? 0;

  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const todayLabel = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  const actions = [
    ...(features.share
      ? [
          { href: "/ride", icon: "search" as const, label: "Find a ride", hint: "Colleagues going your way", tone: "bg-ink text-white", tile: "bg-white/10 text-lime" },
          { href: "/drive", icon: "wheel" as const, label: "Offer a ride", hint: "Share your empty seats", tone: "bg-lime text-ink", tile: "bg-ink/10" },
          { href: "/commute", icon: "calendar" as const, label: "Plan my week", hint: "Book your ride days", tone: "bg-white", tile: "bg-[#DCE6FF] text-[#1E3A8A]" },
        ]
      : []),
    { href: "/issues", icon: "flag" as const, label: "Report an issue", hint: "Tell HR what went wrong", tone: "bg-white", tile: "bg-[#FFEDD5] text-[#9A3412]" },
  ];
  const weekTone = (st: string | null) => (st === "OFFICE" ? "bg-ink text-white" : st === "WFH" || st === "LEAVE" ? "bg-[#FFEDD5] text-[#9A3412]" : "bg-surface text-muted");

  return (
    <section className="flex max-w-6xl flex-col gap-6">
      {/* Hero: greeting, where to, and your numbers */}
      <div className="relative animate-rise overflow-hidden rounded-[30px] bg-ink p-6 text-white shadow-lift sm:p-8">
        <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-lime/20 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-28 left-1/4 h-64 w-64 rounded-full bg-[#2563eb]/25 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-[3px] text-lime">{todayLabel}</p>
            <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">{hello}{first ? `, ${first}` : ""}</h1>
            <p className="mt-1 text-[#B8C2D6]">{org ? `${org.organization.name} · ride to work with your colleagues` : ""}</p>
          </div>
          {features.share && (
            <Link href="/ride" className="group flex w-full max-w-md items-center gap-3 rounded-2xl bg-white p-2 pl-4 text-ink shadow-lift transition-transform hover:-translate-y-0.5 sm:w-auto sm:min-w-[340px]">
              <Icon name="search" size={18} className="text-muted" />
              <span className="flex-1 text-sm font-bold text-muted">Where are you going?</span>
              <span className="flex h-10 items-center rounded-xl bg-lime px-4 text-sm font-extrabold">Find a ride</span>
            </Link>
          )}
        </div>
        {data && data.stats.length > 0 && (
          <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {data.stats.map((t) => (
              <div key={t.key} className="rounded-2xl bg-white/[.08] p-4 ring-1 ring-white/15 sm:p-5">
                <span className="block text-3xl font-extrabold tabular-nums sm:text-4xl">{t.value}</span>
                <span className="mt-1 block text-sm font-extrabold capitalize text-white/90 sm:text-base">{t.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {failed && <p className="text-sm text-danger">Could not load your dashboard. Try again in a moment.</p>}

      <nav aria-label="Quick actions" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {actions.map((q, i) => (
          <Link key={q.href} href={q.href} style={{ animationDelay: `${i * 50}ms` }} className={`group flex animate-rise items-center gap-3 rounded-[22px] p-4 shadow-soft ring-1 ring-line/60 transition-all hover:-translate-y-0.5 hover:shadow-lift ${q.tone}`}>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${q.tile}`}><Icon name={q.icon} size={20} /></span>
            <span className="min-w-0"><span className="block font-extrabold">{q.label}</span><span className={`block truncate text-xs ${q.tone.includes("text-white") ? "text-[#B8C2D6]" : "text-muted"}`}>{q.hint}</span></span>
          </Link>
        ))}
      </nav>

      {!data && !failed && <Skeleton className="h-48" />}

      {data && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-4">
            {next ? (
              <div className="relative flex flex-col gap-4 overflow-hidden rounded-[26px] bg-gradient-to-br from-ink to-[#16233F] p-6 text-white shadow-lift">
                <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-lime/20 blur-3xl" />
                <div className="relative flex flex-wrap items-center gap-2">
                  <Badge tone="lime">Your next ride</Badge>
                  <Badge tone="neutral">{next.role}</Badge>
                  {next.status === "IN_PROGRESS" && <Badge tone="success" dot>live now</Badge>}
                  <span className="ml-auto text-sm font-bold text-lime">{fmtWhen(next.at)}</span>
                </div>
                <div className="relative flex items-stretch gap-4">
                  <span className="flex flex-col items-center py-1"><span className="h-3 w-3 rounded-full border-[3px] border-white" /><span className="my-1 w-0.5 flex-1 bg-white/25" /><span className="h-3 w-3 rounded-sm bg-lime" /></span>
                  <span className="flex min-w-0 flex-col justify-between gap-3">
                    <span className="truncate text-lg font-extrabold">{next.from}</span>
                    <span className="truncate text-lg font-extrabold">{next.to}</span>
                  </span>
                </div>
                <p className="relative text-sm text-[#B8C2D6]">{next.sub}</p>
                <div className="relative flex flex-wrap gap-2">
                  <Link href={next.href} className="inline-flex h-11 items-center rounded-2xl bg-lime px-5 text-sm font-extrabold text-ink">{next.status === "IN_PROGRESS" ? "Open live trip" : "View ride"}</Link>
                  <Link href={`/messages/${next.rideId}`} className="inline-flex h-11 items-center rounded-2xl border-[1.5px] border-white/25 px-5 text-sm font-extrabold">Messages</Link>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-start gap-4 rounded-[26px] bg-white p-6 shadow-soft ring-1 ring-line/60 sm:flex-row sm:items-center">
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-3xl bg-lime/40"><Icon name="car" size={28} /></span>
                <span className="min-w-0 flex-1"><span className="block text-xl font-extrabold">No ride planned yet</span><span className="text-sm text-muted">Find a colleague going your way, or offer your own empty seats.</span></span>
                {features.share && <div className="flex gap-2"><Link href="/ride" className="inline-flex h-11 items-center rounded-2xl bg-ink px-5 text-sm font-extrabold text-white">Find a ride</Link><Link href="/drive" className="inline-flex h-11 items-center rounded-2xl bg-surface-2 px-5 text-sm font-extrabold">Offer</Link></div>}
              </div>
            )}

            {rest.length > 0 && (
              <div className="flex flex-col gap-2 rounded-[26px] bg-white p-5 shadow-soft ring-1 ring-line/60">
                <h2 className="flex items-center gap-2 font-extrabold"><Icon name="clock" size={16} /> Upcoming Rides</h2>
                {rest.slice(0, 3).map((u) => (
                  <Link key={u.key} href={u.href} className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 transition-colors hover:bg-surface-2">
                    <Badge tone={u.role === "Waiting" ? "warning" : "neutral"} dot={u.role === "Waiting"}>{u.role === "Waiting" ? "waiting for driver" : u.role}</Badge>
                    <span className="min-w-0 flex-1 truncate text-sm font-extrabold">{u.from} → {u.to}</span>
                    <span className="text-xs font-bold text-muted">{fmtWhen(u.at)}</span>
                  </Link>
                ))}
                {rest.length > 3 && <Link href="/trips" className="w-fit text-sm font-extrabold underline">Show more ({rest.length - 3} more)</Link>}
                <Link href="/trips?section=history" className="w-fit text-xs font-bold text-muted underline">Ride history</Link>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4">
            {features.share && impact && (
              <div className="flex flex-col gap-3 rounded-[26px] bg-lime/30 p-5 ring-1 ring-lime/60">
                <span className="flex items-center gap-2 font-extrabold"><Icon name="route" size={16} /> My month in shared rides</span>
                <span className="grid grid-cols-2 gap-3">
                  <span className="rounded-2xl bg-white/80 p-3"><span className="block text-3xl font-extrabold tabular-nums">{impact.km}</span><span className="block text-sm font-extrabold text-ink/75">Km covered</span></span>
                  <span className="rounded-2xl bg-white/80 p-3"><span className="block text-3xl font-extrabold tabular-nums">{impact.trips + impact.drives}</span><span className="block text-sm font-extrabold text-ink/75">{impact.trips + impact.drives === 1 ? "Ride completed" : "Rides completed"}</span></span>
                </span>
                <span className="text-sm font-semibold text-ink/75">
                  {impact.trips || impact.carried
                    ? [impact.trips && `${impact.trips} ${impact.trips === 1 ? "trip" : "trips"} as a rider`, impact.drives && `${impact.drives} ${impact.drives === 1 ? "ride" : "rides"} driven`, impact.carried && `${impact.carried} ${impact.carried === 1 ? "rider" : "riders"} carried`].filter(Boolean).join(" · ") + "."
                    : "Share a ride this month and see it add up here."}
                </span>
              </div>
            )}
            {features.share && data.week.length > 0 && (
              <Link href="/commute" className="flex flex-col gap-3 rounded-[26px] bg-white p-5 shadow-soft ring-1 ring-line/60 transition-shadow hover:shadow-lift">
                <span className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 font-extrabold"><Icon name="calendar" size={16} /> My week</span><span className="text-xs font-bold text-muted underline">Plan</span></span>
                <span className="grid grid-cols-7 gap-1.5">
                  {data.week.map((d) => {
                    const dt = new Date(`${d.date}T12:00:00Z`);
                    const ride = [d.toOffice.state, d.toHome.state].includes("BOOKED");
                    return (
                      <span key={d.date} className={`relative flex flex-col items-center gap-0.5 rounded-2xl py-2 ${weekTone(d.status)}`}>
                        <span className="text-xs font-extrabold uppercase opacity-90">{dt.toLocaleDateString("en-IN", { weekday: "short" }).slice(0, 2)}</span>
                        <span className="text-base font-extrabold">{dt.getUTCDate()}</span>
                        {ride && <span className="h-1.5 w-1.5 rounded-full bg-lime" />}
                      </span>
                    );
                  })}
                </span>
                <span className="text-sm font-semibold text-muted">Dark = ride day · orange = leave · lime dot = ride booked</span>
              </Link>
            )}
            <div className="grid grid-cols-3 gap-3">
              {[
                { href: "/messages", icon: "chat" as const, v: data.unreadChat, k: "messages" },
                { href: "/notifications", icon: "bell" as const, v: data.unreadNotices, k: "notifications" },
                { href: "/drive", icon: "wheel" as const, v: pendingRequests, k: "seat requests" },
              ].map((t) => (
                <Link key={t.k} href={t.href} className="flex flex-col items-center gap-1 rounded-[22px] bg-white p-4 text-center shadow-soft ring-1 ring-line/60 transition-all hover:-translate-y-0.5 hover:shadow-lift">
                  <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${t.v ? "bg-lime" : "bg-surface-2"}`}><Icon name={t.icon} size={18} /></span>
                  <span className="text-2xl font-extrabold tabular-nums">{t.v}</span>
                  <span className="text-sm font-extrabold text-ink/75">New {t.k}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

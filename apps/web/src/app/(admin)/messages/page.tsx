"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { CHAT_RETENTION_DAYS } from "@rydo/shared";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import { Badge, Card, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Booking { id: string; status: string; ride: { id: string; departAt: string; status: string; from: string; to: string; driverName: string } }
interface Driving { id: string; originLabel: string; destinationLabel: string; departAt: string; seatsBooked: number; status: string }
interface PastBooking { id: string; status: string; ride: { id: string; departAt: string; status: string; from: string; to: string; driverName: string } }
interface Drove { id: string; originLabel: string; destinationLabel: string; departAt: string; status: string; ridersCarried: number }
interface Unread { total: number; threads: { rideId: string; count: number }[] }
type Row = { rideId: string; role: "Rider" | "Driver"; title: string; sub: string; when: string; unread: number; done?: boolean };

const LIVE = ["SCHEDULED", "FULL", "IN_PROGRESS"];

/** Every ride where you can chat: your booked rides as a rider, and your rides with riders as a driver. */
export default function MessagesPage() {
  const { org } = useSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string>();

  const fetchRows = useCallback(async () => {
    {
      const [bookings, driving, unread, past, drove] = await Promise.all([
        api<Booking[]>("GET", "/me/bookings"),
        api<Driving[]>("GET", "/rides/driving").catch(() => [] as Driving[]),
        api<Unread>("GET", "/me/chat/unread"),
        api<PastBooking[]>("GET", "/me/bookings/history").catch(() => [] as PastBooking[]),
        api<Drove[]>("GET", "/rides/driving/history").catch(() => [] as Drove[]),
      ]);
      const count = (id: string) => unread.threads.filter((t) => t.rideId === id).reduce((n, t) => n + t.count, 0);
      const asRider: Row[] = bookings
        .filter((b) => ["CONFIRMED", "BOARDED"].includes(b.status) && LIVE.includes(b.ride.status))
        .map((b) => ({ rideId: b.ride.id, role: "Rider", title: `${b.ride.from} → ${b.ride.to}`, sub: `Driver ${b.ride.driverName}`, when: b.ride.departAt, unread: count(b.ride.id) }));
      const asDriver: Row[] = driving
        .filter((r) => r.seatsBooked > 0 && LIVE.includes(r.status))
        .map((r) => ({ rideId: r.id, role: "Driver", title: `${r.originLabel} → ${r.destinationLabel}`, sub: `${r.seatsBooked} ${r.seatsBooked === 1 ? "rider" : "riders"}`, when: r.departAt, unread: count(r.id) }));
      // Chat stays open after a completed ride, for as long as messages are kept.
      const since = new Date(Date.now() - CHAT_RETENTION_DAYS * 86_400_000).toISOString();
      const pastRider: Row[] = past
        .filter((b) => b.status === "COMPLETED" && b.ride.status === "COMPLETED" && b.ride.departAt > since)
        .map((b) => ({ rideId: b.ride.id, role: "Rider", title: `${b.ride.from} → ${b.ride.to}`, sub: `Driver ${b.ride.driverName}`, when: b.ride.departAt, unread: count(b.ride.id), done: true }));
      const pastDriver: Row[] = drove
        .filter((r) => r.status === "COMPLETED" && r.ridersCarried > 0 && r.departAt > since)
        .map((r) => ({ rideId: r.id, role: "Driver", title: `${r.originLabel} → ${r.destinationLabel}`, sub: `${r.ridersCarried} ${r.ridersCarried === 1 ? "rider" : "riders"}`, when: r.departAt, unread: count(r.id), done: true }));
      const upcoming = [...asRider, ...asDriver].sort((a, b) => a.when.localeCompare(b.when));
      const seen = new Set(upcoming.map((r) => `${r.role}-${r.rideId}`));
      const done = [...pastRider, ...pastDriver].filter((r) => !seen.has(`${r.role}-${r.rideId}`)).sort((a, b) => b.when.localeCompare(a.when));
      return [...upcoming, ...done];
    }
  }, []);

  useEffect(() => {
    if (!org) return;
    const run = () => fetchRows().then(setRows, () => setError("Could not load your messages."));
    run();
    const t = setInterval(run, 20_000);
    return () => clearInterval(t);
  }, [org, fetchRows]);

  return (
    <section className="flex max-w-5xl flex-col gap-5">
      <PageHeader title="Messages" sub="Chat opens when a seat is confirmed, between the driver and that rider only. After the ride it stays open for 3 months, then the messages are deleted." />
      {error && <Notice tone="error">{error}</Notice>}
      {!rows && !error && <Skeleton className="h-24" />}
      {rows?.length === 0 && (
        <EmptyState icon="chat" title="No Chats Yet">
          Once a driver accepts your seat, or a rider books your ride, you can message each other here.
        </EmptyState>
      )}
      {[
        { key: "up", title: null, list: rows?.filter((r) => !r.done) ?? [] },
        { key: "done", title: "Completed rides, last 3 months", list: rows?.filter((r) => r.done) ?? [] },
      ]
        .filter((g) => g.list.length > 0)
        .map((g) => (
          <div key={g.key} className="flex flex-col gap-3">
            {g.title && <h2 className="text-sm font-extrabold uppercase tracking-wider text-muted">{g.title}</h2>}
      <div className="grid gap-3 md:grid-cols-2">
        {g.list.map((r) => (
          <Link key={`${r.role}-${r.rideId}`} href={`/messages/${r.rideId}`}>
            <Card className={`flex items-center gap-4 transition-all hover:-translate-y-0.5 hover:shadow-lift ${r.unread > 0 ? "ring-2 ring-lime" : ""}`}>
              <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${r.unread > 0 ? "bg-lime text-ink" : "bg-ink text-lime"}`}><Icon name="chat" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-extrabold">{r.title}</span>
                <span className="block text-sm text-muted">{fmtWhen(r.when)} · {r.sub}</span>
              </span>
              <Badge tone="neutral">{r.done ? `${r.role} · done` : r.role}</Badge>
              {r.unread > 0 && <Badge tone="lime">{r.unread} new</Badge>}
            </Card>
          </Link>
        ))}
      </div>
          </div>
        ))}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { LatLng } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { fmtTime, fmtWhen } from "@/lib/format";
import { toPath, useNow } from "@/lib/use-now";
import { Avatar, Badge, Button, EmptyState, Notice, Ring, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { EndSquare, StartDot } from "@/components/trip-bits";
import { MapView, type MapMarker } from "@/components/map/map-view";

interface RequestView {
  id: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "EXPIRED" | "CANCELLED";
  seats: number;
  createdAt: string;
  expiresAt: string;
  matchScore: number | null;
  reasons: string[] | null;
  pickupLabel: string;
  dropLabel: string;
  pickup: LatLng | null;
  drop: LatLng | null;
  rider: { membershipId: string; name: string; photoUrl: string | null; department: string | null; reliability: number; rating: number | null; ratingCount: number; ridesTaken: number; memberSince: string };
  ride: { id: string; departAt: string; status: string; from: string; to: string; seatsTotal: number; seatsBooked: number; route: string | null };
}

const STATUS: Record<RequestView["status"], { label: string; tone: "warning" | "success" | "neutral" }> = {
  PENDING: { label: "waiting for your answer", tone: "warning" },
  ACCEPTED: { label: "accepted", tone: "success" },
  DECLINED: { label: "declined", tone: "neutral" },
  EXPIRED: { label: "no answer in time", tone: "neutral" },
  CANCELLED: { label: "cancelled by the rider", tone: "neutral" },
};

/** A seat request on one of my rides, opened from the notification: who asks, where to pick them up, and Accept or Decline. */
export default function SeatRequestPage() {
  const { id } = useParams<{ id: string }>();
  const [req, setReq] = useState<RequestView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const now = useNow(1000);

  const load = useCallback(() => api<RequestView>("GET", `/requests/${id}`), [id]);
  useEffect(() => {
    load().then(setReq, (e) => setFailed(e instanceof RequestError ? e.message : "Could not load this request."));
  }, [load]);

  if (failed) return <EmptyState icon="users" title="Request Not Found">{failed} <Link href="/drive" className="font-extrabold underline">Back to Drive</Link></EmptyState>;
  if (!req) return <Skeleton className="h-96 max-w-5xl" />;

  const left = Math.max(0, new Date(req.expiresAt).getTime() - now);
  const open = req.status === "PENDING" && left > 0;
  const status = open || req.status !== "PENDING" ? STATUS[req.status] : STATUS.EXPIRED;
  const seatsLeft = req.ride.seatsTotal - req.ride.seatsBooked;

  async function answer(kind: "accept" | "decline") {
    setBusy(kind);
    setMsg(undefined);
    try {
      await api("POST", `/requests/${id}/${kind}`);
      setReq(await load());
      setMsg({ tone: "ok", text: kind === "accept" ? `${req!.rider.name} is booked. They see your car and get a PIN for the ride.` : "Declined. RYDO looks for another ride for them." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  }

  const markers: MapMarker[] = [];
  if (req.pickup) markers.push({ id: "pickup", at: req.pickup, kind: "pickup", label: "Pickup", title: req.pickupLabel });
  if (req.drop) markers.push({ id: "drop", at: req.drop, kind: "drop", label: "Drop", title: req.dropLabel });
  // The reasons were written for the rider search; the ones about the driver (rating, verification) say nothing about this rider.
  const reasons = (req.reasons ?? []).filter((r) => !/^(Rated |New driver|Driver from|Verified)/.test(r));
  const since = new Date(req.rider.memberSince).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)]">
      <div className="flex min-w-0 flex-col gap-5">
        <Link href={`/drive/rides/${req.ride.id}`} className="flex w-fit items-center gap-1 text-sm font-bold text-muted hover:text-ink"><Icon name="arrowRight" size={14} className="rotate-180" /> Your ride, {fmtWhen(req.ride.departAt)}</Link>
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <div className="flex flex-col gap-5 rounded-[26px] bg-white p-6 shadow-soft ring-1 ring-line/60">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar name={req.rider.name} size={72} photoUrl={req.rider.photoUrl} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-2xl font-extrabold">{req.rider.name}</span>
              <span className="text-sm text-muted">{[req.rider.department, `on RYDO since ${since}`].filter(Boolean).join(" · ")}</span>
              <span><Badge tone={status.tone} dot={open}>{status.label}</Badge></span>
            </span>
            {req.matchScore != null && (
              <Ring value={req.matchScore / 100} tone="lime" size={64}>
                <span className="text-sm font-extrabold">{req.matchScore}<span className="text-[10px]">%</span></span>
              </Ring>
            )}
          </div>

          <dl className="grid grid-cols-3 gap-3">
            {[
              { k: "Rating", v: req.rider.rating ? `★ ${req.rider.rating.toFixed(1)}` : "new", sub: `${req.rider.ratingCount} ${req.rider.ratingCount === 1 ? "rating" : "ratings"}` },
              { k: "Reliability", v: `${Math.round(req.rider.reliability)}%`, sub: "turns up as booked" },
              { k: "Rides taken", v: String(req.rider.ridesTaken), sub: "completed" },
            ].map((x) => (
              <div key={x.k} className="rounded-2xl bg-surface p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">{x.k}</dt>
                <dd className="text-xl font-extrabold">{x.v}</dd>
                <dd className="text-xs text-muted">{x.sub}</dd>
              </div>
            ))}
          </dl>

          <ol className="relative flex flex-col gap-3 pl-6 text-sm">
            <span aria-hidden="true" className="absolute bottom-2 left-[6px] top-2 border-l-2 border-dotted border-line-strong" />
            <li className="relative"><span className="absolute -left-6 top-0.5"><StartDot /></span><span className="font-extrabold">Pick up at</span> <span className="text-muted">{req.pickupLabel}</span></li>
            <li className="relative"><span className="absolute -left-6 top-0.5"><EndSquare /></span><span className="font-extrabold">Drop at</span> <span className="text-muted">{req.dropLabel}</span></li>
          </ol>

          {reasons.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs text-muted">
              {reasons.map((r) => <li key={r} className="flex items-center gap-1.5"><Icon name="check" size={14} className="text-success" />{r}</li>)}
            </ul>
          )}

          <p className="flex items-start gap-2 text-sm text-muted">
            <Icon name="car" size={16} className="mt-0.5 shrink-0" />
            <span className="min-w-0">{req.ride.from} → {req.ride.to} · leaves {fmtTime(req.ride.departAt)} · {seatsLeft} {seatsLeft === 1 ? "seat" : "seats"} left</span>
          </p>

          {open ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="lime" loading={busy === "accept"} disabled={!!busy || seatsLeft < req.seats} onClick={() => answer("accept")}>Accept</Button>
              <Button variant="ghost" loading={busy === "decline"} disabled={!!busy} onClick={() => answer("decline")}>Decline</Button>
              <span className="text-xs font-bold text-muted">Answer within {left > 120_000 ? `${Math.ceil(left / 60_000)} minutes` : `${Math.ceil(left / 1000)} seconds`}</span>
            </div>
          ) : (
            <Link href={`/drive/rides/${req.ride.id}`} className="inline-flex h-11 w-fit items-center rounded-2xl bg-ink px-5 text-sm font-extrabold text-white">Open the ride</Link>
          )}
          <p className="text-xs text-muted">Their phone number and email stay private. Once you accept, you can message each other in RYDO.</p>
        </div>
      </div>

      <div className="order-first lg:order-none">
        <div className="lg:sticky lg:top-[84px]">
          <MapView routes={[{ id: req.ride.id, path: toPath(req.ride.route), active: true }]} markers={markers} className="h-64 sm:h-80 lg:h-[calc(100vh-108px)]">
            <span className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold shadow-lift backdrop-blur">Your route and their pickup</span>
          </MapView>
        </div>
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { RegularRideView, RideAlertView } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { Avatar, Badge, Button, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** "Mon–Fri", "Every day", or "Mon, Wed, Fri". */
export function dayList(days: number[]) {
  const d = [...days].sort();
  if (d.length === 7) return "Every day";
  if (d.join() === "1,2,3,4,5") return "Mon–Fri";
  return d.map((x) => DAYS[x - 1]).join(", ");
}
/** "08:30" → "8:30 am". */
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "pm" : "am"}`;
};

const STATUS: Record<RegularRideView["status"], { label: string; tone: "warning" | "success" | "neutral" }> = {
  PENDING: { label: "waiting for the driver", tone: "warning" },
  ACTIVE: { label: "regular", tone: "success" },
  DECLINED: { label: "declined", tone: "neutral" },
  STOPPED: { label: "stopped", tone: "neutral" },
};

/** My regular rides as a rider (and the ones I drive), with Stop. Shown at the top of My trips. */
export function RegularRidesList() {
  const [list, setList] = useState<{ asRider: RegularRideView[]; asDriver: RegularRideView[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const load = () => api<{ asRider: RegularRideView[]; asDriver: RegularRideView[] }>("GET", "/me/regular-rides").then(setList, () => setList({ asRider: [], asDriver: [] }));
  useEffect(() => {
    api<{ asRider: RegularRideView[]; asDriver: RegularRideView[] }>("GET", "/me/regular-rides").then(setList, () => setList({ asRider: [], asDriver: [] }));
  }, []);

  async function stop(g: RegularRideView) {
    if (!confirm(`Stop riding regularly with ${g.with.name}? Seats already booked stay booked; cancel any you do not need.`)) return;
    setBusy(g.id);
    try {
      await api("POST", `/regular-rides/${g.id}/stop`);
      setMsg({ tone: "ok", text: "Stopped. No new seats are booked for you." });
      await load();
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  }

  const rows = list?.asRider ?? [];
  const driving = (list?.asDriver ?? []).filter((g) => g.status === "PENDING" || g.status === "ACTIVE");
  if (!rows.length && !driving.length) return null;
  return (
    <div id="regular" className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-ink text-lime"><Icon name="repeat" size={16} /></span> Regular rides</h2>
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
      {rows.map((g) => (
        <div key={g.id} className="flex flex-wrap items-center gap-3 rounded-[22px] bg-white p-4 shadow-soft ring-1 ring-line/70">
          <Avatar name={g.with.name} size={44} photoUrl={g.with.photoUrl} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-extrabold">With {g.with.name} · {dayList(g.plan.daysOfWeek)} at {clock(g.plan.time)}</span>
            <span className="text-sm text-muted">{g.plan.from} → {g.plan.to} · pickup {g.pickupLabel}{g.status === "ACTIVE" ? ` · ${g.upcomingBookings} upcoming ${g.upcomingBookings === 1 ? "seat" : "seats"} booked` : ""}</span>
          </span>
          <Badge tone={STATUS[g.status].tone} dot={g.status === "PENDING"}>{STATUS[g.status].label}</Badge>
          {(g.status === "PENDING" || g.status === "ACTIVE") && <Button variant="ghost" className="h-9 px-3 text-xs" loading={busy === g.id} disabled={!!busy} onClick={() => stop(g)}>{g.status === "PENDING" ? "Withdraw" : "Stop"}</Button>}
        </div>
      ))}
      {driving.length > 0 && (
        <p className="text-sm text-muted">
          You drive {driving.length} regular {driving.length === 1 ? "rider" : "riders"}. {driving.some((g) => g.status === "PENDING") && <strong className="text-ink">Some are waiting for your answer. </strong>}
          <Link href={`/drive/plans/${driving[0].ridePlanId}`} className="font-extrabold text-ink underline">Open your posted ride</Link>
        </p>
      )}
    </div>
  );
}

/** My ride alerts ("tell me about new rides on this route"), with Remove. Shown under the waitlist in My trips. */
export function RideAlertsList() {
  const [list, setList] = useState<RideAlertView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    api<RideAlertView[]>("GET", "/me/ride-alerts").then(setList, () => setList([]));
  }, []);

  async function remove(id: string) {
    setBusy(id);
    try {
      await api("DELETE", `/me/ride-alerts/${id}`);
      setList((l) => l?.filter((a) => a.id !== id) ?? null);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-lime text-ink"><Icon name="bell" size={16} /></span> Ride alerts <Badge tone="neutral">{list?.length ?? 0}</Badge></h2>
      {list?.length === 0 && (
        <p className="rounded-[22px] bg-white p-4 text-sm text-muted shadow-soft">
          No alerts. In <Link href="/ride" className="font-extrabold text-ink underline">Find a ride</Link>, search your route and tap &quot;Alert me about new rides&quot;: you hear as soon as a colleague posts one.
        </p>
      )}
      {list?.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-[22px] bg-white p-4 shadow-soft ring-1 ring-line/70">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2"><Icon name="bell" size={18} /></span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-extrabold">{a.criteria.pickup.label} → {a.criteria.drop.label}</span>
            <span className="text-sm text-muted">
              {dayList(a.criteria.daysOfWeek)}, {clock(a.criteria.fromTime)}–{clock(a.criteria.toTime)}
              {a.criteria.vehicleType === "BIKE" ? " · bikes" : a.criteria.vehicleType === "CAR" ? " · cars" : ""}
              {a.criteria.womenOnly ? " · women-only" : ""}
              {a.lastNotifiedAt ? ` · last alert ${new Date(a.lastNotifiedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
            </span>
          </span>
          <Button variant="ghost" className="h-9 px-3 text-xs" loading={busy === a.id} onClick={() => remove(a.id)}>Remove</Button>
        </div>
      ))}
    </div>
  );
}

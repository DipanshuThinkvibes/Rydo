"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { RegularRideView, RidePlanView } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import { Avatar, Badge, Button, Card, EmptyState, Notice, PageHeader, Skeleton, Stepper, Toggle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Plate, Seats } from "@/components/trip-bits";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const field = "h-12 w-full rounded-2xl border-[1.5px] border-line-strong bg-white px-3 text-base font-bold outline-none focus:border-ink disabled:opacity-50";

/** One posted ride (a ride plan): what it is, its upcoming rides, and changing the times, seats or women-only. */
export default function PostedRidePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { features } = useSession();
  const [plan, setPlan] = useState<RidePlanView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [form, setForm] = useState({ departTime: "", returnTime: "", withReturn: false, seats: 1, womenOnly: false });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState<"save" | "stop" | null>(null);
  /** Riders are booked and a time changed: ask whether to tell them before saving. */
  const [asking, setAsking] = useState(false);
  /** Riders who ride this plan every day (asked, or agreed). */
  const [regulars, setRegulars] = useState<RegularRideView[] | null>(null);
  const loadRegulars = useCallback(() => api<{ asDriver: RegularRideView[] }>("GET", "/me/regular-rides").then((r) => setRegulars(r.asDriver.filter((g) => g.ridePlanId === id && (g.status === "PENDING" || g.status === "ACTIVE"))), () => setRegulars([])), [id]);
  useEffect(() => {
    void loadRegulars();
  }, [loadRegulars]);
  const [regBusy, setRegBusy] = useState<string | null>(null);
  async function answerRegular(g: RegularRideView, what: "accept" | "decline" | "stop") {
    if (what === "stop" && !confirm(`Stop taking ${g.with.name} regularly? Seats already booked stay booked.`)) return;
    setRegBusy(g.id);
    setMsg(undefined);
    try {
      const r = await api<{ booked?: number }>("POST", `/regular-rides/${g.id}/${what}`);
      setMsg({ tone: "ok", text: what === "accept" ? `${g.with.name} rides with you regularly now${r.booked ? `: booked on the next ${r.booked} ${r.booked === 1 ? "ride" : "rides"}` : ""}.` : what === "decline" ? `Declined. ${g.with.name} can still ask for single rides.` : "Stopped. No new seats are booked for them." });
      await loadRegulars();
      fill(await api<RidePlanView>("GET", `/ride-plans/${id}`));
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
    } finally {
      setRegBusy(null);
    }
  }

  const fill = useCallback((p: RidePlanView) => {
    setPlan(p);
    setForm({ departTime: p.departTime, returnTime: p.returnTime ?? "", withReturn: !!p.returnTime, seats: p.seats, womenOnly: p.womenOnly });
  }, []);
  useEffect(() => {
    api<RidePlanView>("GET", `/ride-plans/${id}`).then(fill, (e) => setFailed(e instanceof RequestError ? e.message : "Could not load this ride."));
  }, [id, fill]);

  if (failed) return <EmptyState icon="route" title="Ride Not Found">{failed} <Link href="/drive" className="font-extrabold underline">Back to Drive</Link></EmptyState>;
  if (!plan) return <Skeleton className="h-96 max-w-3xl" />;

  const returnTime = form.withReturn ? form.returnTime || null : null;
  const changes = {
    ...(form.departTime !== plan.departTime ? { departTime: form.departTime } : {}),
    ...(returnTime !== plan.returnTime ? { returnTime } : {}),
    ...(form.seats !== plan.seats ? { seats: form.seats } : {}),
    ...(form.womenOnly !== plan.womenOnly ? { womenOnly: form.womenOnly } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const timeMoved = "departTime" in changes || ("returnTime" in changes && !!returnTime && !!plan.returnTime);
  const days = plan.oneOffDate ? `Once, ${fmtWhen(`${plan.oneOffDate}T12:00:00+05:30`).split(",")[0]}` : plan.daysOfWeek.map((d) => DAYS[d - 1]).join(", ");

  async function save(notifyRiders: boolean) {
    setAsking(false);
    setBusy("save");
    setFields({});
    setMsg(undefined);
    try {
      const r = await api<{ movedRides: number; cancelledReturns: number; ridesCreated: number; notified: number }>("PATCH", `/ride-plans/${id}`, { ...changes, notifyRiders });
      fill(await api<RidePlanView>("GET", `/ride-plans/${id}`));
      const bits = [
        r.movedRides ? `${r.movedRides} upcoming ${r.movedRides === 1 ? "ride moved" : "rides moved"} to the new time` : null,
        r.cancelledReturns ? `${r.cancelledReturns} return ${r.cancelledReturns === 1 ? "ride" : "rides"} cancelled` : null,
        r.ridesCreated ? `${r.ridesCreated} new ${r.ridesCreated === 1 ? "ride" : "rides"} added` : null,
        r.notified ? `${r.notified} ${r.notified === 1 ? "rider was" : "riders were"} told` : null,
      ].filter(Boolean);
      setMsg({ tone: "ok", text: `Saved.${bits.length ? ` ${bits.join(", ")}.` : ""}` });
    } catch (e) {
      if (e instanceof RequestError) {
        setFields(e.fields ?? {});
        setMsg({ tone: "error", text: e.message });
      }
    } finally {
      setBusy(null);
    }
  }

  async function stop() {
    if (!confirm(plan!.bookedRiders ? `Stop this ride? ${plan!.bookedRiders} booked ${plan!.bookedRiders === 1 ? "rider is" : "riders are"} told, and their seats are cancelled.` : "Stop this ride? Its upcoming rides are cancelled.")) return;
    setBusy("stop");
    try {
      await api("DELETE", `/ride-plans/${id}`);
      router.push("/drive");
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work." });
      setBusy(null);
    }
  }

  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <Link href="/drive" className="flex w-fit items-center gap-1 text-sm font-bold text-muted hover:text-ink"><Icon name="arrowRight" size={14} className="rotate-180" /> Drive</Link>
      <PageHeader title="Your Posted Ride" sub={`${plan.originLabel} → ${plan.destinationLabel}`} action={<Badge tone={plan.active ? "success" : "neutral"}>{plan.active ? "active" : "stopped"}</Badge>} />
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      <Card className="flex flex-col gap-3">
        <dl className="grid gap-3 sm:grid-cols-2">
          {[
            { k: "Days", v: days },
            { k: "Leaves at", v: plan.departTime },
            { k: "Return", v: plan.returnTime ?? "No return trip" },
            { k: "Seats offered", v: `${plan.seats}${plan.womenOnly ? " · women riders only" : ""}` },
          ].map((r) => (
            <div key={r.k} className="rounded-2xl bg-surface p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">{r.k}</dt>
              <dd className="font-extrabold">{r.v}</dd>
            </div>
          ))}
        </dl>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <Icon name="car" size={16} /> {plan.vehicle.make} {plan.vehicle.model} <Plate plate={plan.vehicle.plateNumber} />
          {plan.bookedRiders > 0 && <Badge tone="lime">{plan.bookedRiders} {plan.bookedRiders === 1 ? "rider" : "riders"} booked</Badge>}
        </p>
      </Card>

      {plan.active && (
        <Card title="Change This Ride" sub="The route and days stay as posted. Upcoming rides follow the new times and seats." icon="settings">
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!dirty) return;
              if (timeMoved && plan.bookedRiders > 0) setAsking(true);
              else void save(false);
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-bold" htmlFor="p-depart">
                Leave at
                <input id="p-depart" type="time" required value={form.departTime} onChange={(e) => setForm({ ...form, departTime: e.target.value })} className={field} />
                {fields.departTime && <span className="text-xs text-danger">{fields.departTime}</span>}
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-bold" htmlFor="p-return">
                <span className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[#0B1426]" checked={form.withReturn} onChange={(e) => setForm({ ...form, withReturn: e.target.checked, returnTime: form.returnTime || "18:30" })} /> Return trip at</span>
                <input id="p-return" type="time" disabled={!form.withReturn} value={form.returnTime} onChange={(e) => setForm({ ...form, returnTime: e.target.value })} className={field} />
                {fields.returnTime && <span className="text-xs text-danger">{fields.returnTime}</span>}
              </label>
            </div>
            {plan.returnTime && !form.withReturn && <p className="rounded-2xl bg-[#FFEDD5] px-3 py-2 text-sm font-bold text-[#9A3412]">Removing the return trip cancels those rides. Riders booked on them are told.</p>}
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-bold">Seats</span>
              <Stepper label="Seats" value={form.seats} onChange={(n) => setForm({ ...form, seats: n })} min={1} max={plan.vehicle.seatCapacity} />
              {fields.seats && <span className="text-xs text-danger">{fields.seats}</span>}
            </div>
            {features.womenOnly && (
              <div className="rounded-2xl bg-surface px-4 py-1">
                <Toggle label="Women riders only" hint="Only women colleagues can book" checked={form.womenOnly} onChange={(v) => setForm({ ...form, womenOnly: v })} />
              </div>
            )}
            {fields.womenOnly && <span className="text-xs text-danger">{fields.womenOnly}</span>}

            {asking ? (
              <div className="flex flex-col gap-3 rounded-2xl bg-lime/30 p-4">
                <p className="font-extrabold">Tell your riders about the new time?</p>
                <p className="text-sm text-muted">{plan.bookedRiders} {plan.bookedRiders === 1 ? "person has" : "people have"} booked. They get a notification and an email with the new time, and can cancel if it does not suit them.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" loading={busy === "save"} onClick={() => save(true)}>Yes, tell them</Button>
                  <Button type="button" variant="ghost" disabled={busy === "save"} onClick={() => save(false)}>No, just save</Button>
                  <Button type="button" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <Button type="submit" className="self-start" disabled={!dirty} loading={busy === "save"}>Save changes</Button>
            )}
          </form>
        </Card>
      )}

      {regulars && regulars.length > 0 && (
        <Card title="Regular Riders" sub="Say yes once: RYDO books their seat on each ride of that trip, except the days they are on leave." icon="repeat">
          <ul className="flex flex-col divide-y divide-line">
            {regulars.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <Avatar name={g.with.name} size={40} photoUrl={g.with.photoUrl} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-extrabold">{g.with.name}</span>
                  <span className="text-muted">{g.leg === "OUT" ? "Going" : "Return"} at {g.plan.time} · pickup {g.pickupLabel}{g.status === "ACTIVE" ? ` · ${g.upcomingBookings} upcoming ${g.upcomingBookings === 1 ? "seat" : "seats"} booked` : ""}</span>
                </span>
                {g.status === "PENDING" ? (
                  <span className="flex gap-2">
                    <Button variant="lime" className="h-9 px-4 text-sm" loading={regBusy === g.id} disabled={!!regBusy} onClick={() => answerRegular(g, "accept")}>Accept</Button>
                    <Button variant="ghost" className="h-9 px-4 text-sm" disabled={!!regBusy} onClick={() => answerRegular(g, "decline")}>Decline</Button>
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Badge tone="success">regular</Badge>
                    <Button variant="ghost" className="h-9 px-3 text-xs" loading={regBusy === g.id} disabled={!!regBusy} onClick={() => answerRegular(g, "stop")}>Stop</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Upcoming Rides" sub="Open a ride to see its riders and requests." icon="calendar">
        {plan.rides.length === 0 ? (
          <p className="text-sm text-muted">No rides coming up from this plan.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {plan.rides.map((r) => (
              <li key={r.id}>
                <Link href={`/drive/rides/${r.id}`} className="group flex flex-wrap items-center gap-3 py-3 text-sm">
                  <Badge tone="neutral">{r.leg === "OUT" ? "Going" : "Return"}</Badge>
                  <span className="min-w-0 flex-1 font-extrabold group-hover:underline">{fmtWhen(r.departAt)}</span>
                  <Seats booked={r.seatsBooked} total={r.seatsTotal} />
                  {r.status === "FULL" && <Badge tone="lime">full</Badge>}
                  <Icon name="arrowRight" size={16} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {plan.active && (
        <Card title="Stop Offering This Ride" sub="Upcoming rides are cancelled. Booked riders are told and can search again." icon="alert">
          <Button variant="ghost" className="self-start text-danger" loading={busy === "stop"} onClick={stop}>Stop this ride</Button>
        </Card>
      )}
    </section>
  );
}

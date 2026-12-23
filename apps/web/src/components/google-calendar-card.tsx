"use client";

import { useState } from "react";
import Link from "next/link";
import type { CalendarRideView, CalendarView } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { fmtTime, fmtWhen } from "@/lib/format";
import { Badge, Button, Card, Notice, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";

/** Where the Google sign-in comes back to after connecting (read by /calendar/callback). */
export const CALENDAR_RETURN_KEY = "rydo.calendarReturn";

/** "You are busy 9:00–10:00 am" from the free/busy times that overlap a ride. */
export const busyText = (r: CalendarRideView) => `You are busy ${r.busy.map((b) => `${fmtTime(b.start)}–${fmtTime(b.end)}`).join(", ")} in your own calendar.`;

/** The two choices for a clash, shared by the card and the day panel. */
export function ClashChoice({ ride, busy, onResolve }: { ride: CalendarRideView; busy: boolean; onResolve: (r: CalendarRideView, p: "RIDE" | "EVENT") => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="What comes first">
      <Button variant={ride.decision === "RIDE_FIRST" ? "primary" : "ghost"} className="h-9" disabled={busy} onClick={() => onResolve(ride, "RIDE")}>My ride first</Button>
      <Button variant={ride.decision === "EVENT_FIRST" ? "primary" : "ghost"} className="h-9" disabled={busy} onClick={() => onResolve(ride, "EVENT")}>My event first</Button>
    </div>
  );
}

/**
 * Google Calendar in My week: connect once, then every booked seat and ride you drive goes into a "RYDO rides" calendar.
 * When a ride falls on a time you are busy in your own calendar, you choose what comes first, here.
 */
export function GoogleCalendarCard({ cal, busy, onResolve }: { cal: CalendarView | null | undefined; busy: string | null; onResolve: (r: CalendarRideView, p: "RIDE" | "EVENT") => void }) {
  const [connecting, setConnecting] = useState(false);
  const [err, setErr] = useState<string>();

  async function connect() {
    setConnecting(true);
    setErr(undefined);
    try {
      const { url } = await api<{ url: string }>("GET", "/me/calendar/connect-url");
      window.sessionStorage.setItem(CALENDAR_RETURN_KEY, "/commute");
      window.location.href = url;
    } catch (e) {
      setErr(e instanceof RequestError ? e.message : "Could not open Google.");
      setConnecting(false);
    }
  }

  const clashes = cal?.rides.filter((r) => r.state === "CLASH") ?? [];
  const decided = cal?.rides.filter((r) => r.decision) ?? [];
  const inCalendar = cal?.rides.filter((r) => r.state === "IN_CALENDAR").length ?? 0;

  return (
    <Card title="Google Calendar" sub="Your booked rides in your own calendar, and a say when they clash with a meeting." icon="calendar" tone="blue" className="flex flex-col gap-3">
      {err && <Notice tone="error" onClose={() => setErr(undefined)}>{err}</Notice>}
      {cal === undefined ? (
        <Skeleton className="h-20" />
      ) : cal === null ? (
        <p className="text-sm text-muted">Your calendar could not be loaded just now.</p>
      ) : !cal.available ? (
        <p className="rounded-2xl bg-surface p-3 text-sm text-muted">Google Calendar is not switched on for RYDO yet. Ask RYDO support if you would like it.</p>
      ) : !cal.connected ? (
        <div className="flex flex-col gap-3">
          {cal.needsReconnect && <Notice tone="error">Google stopped RYDO from updating your calendar. Connect again to keep your rides up to date.</Notice>}
          <ul className="flex flex-col gap-1.5 text-sm text-muted">
            <li className="flex gap-2"><Icon name="check" size={15} className="mt-0.5 shrink-0 text-success" /> Every seat you book and ride you drive, with a reminder.</li>
            <li className="flex gap-2"><Icon name="check" size={15} className="mt-0.5 shrink-0 text-success" /> A ride at the same time as one of your events? You choose what comes first.</li>
            <li className="flex gap-2"><Icon name="shield" size={15} className="mt-0.5 shrink-0 text-muted" /> RYDO only sees when you are busy, never what your events are.</li>
          </ul>
          <Button className="self-start" loading={connecting} onClick={connect}>
            <Icon name="calendar" size={16} /> {cal.needsReconnect ? "Connect again" : "Connect Google Calendar"}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="success">connected</Badge>
            <span className="min-w-0 truncate font-bold">{cal.googleEmail}</span>
            <span className="text-muted">· {inCalendar} {inCalendar === 1 ? "ride" : "rides"} in your calendar</span>
          </p>
          {clashes.length === 0 ? (
            <p className="rounded-2xl bg-surface p-3 text-sm text-muted">No clashes in the next 14 days.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {clashes.map((r) => (
                <li key={r.rideId} className={`flex flex-col gap-2 rounded-2xl bg-[#FFEDD5]/60 p-3 ${busy === `cal${r.rideId}` ? "opacity-60" : ""}`}>
                  <span className="text-sm">
                    <span className="block font-extrabold">{fmtWhen(r.departAt)} · {r.title}</span>
                    <span className="text-muted">{busyText(r)}</span>
                  </span>
                  <ClashChoice ride={r} busy={!!busy} onResolve={onResolve} />
                </li>
              ))}
            </ul>
          )}
          {decided.length > 0 && <p className="text-xs text-muted">{decided.length} {decided.length === 1 ? "clash" : "clashes"} already decided. Change your mind in calendar settings.</p>}
          <Link href="/settings/calendar" className="w-fit text-sm font-extrabold underline">Calendar settings</Link>
        </div>
      )}
    </Card>
  );
}

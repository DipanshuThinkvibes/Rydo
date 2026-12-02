"use client";

import { useCallback, useEffect, useState } from "react";
import { CALENDAR_COLORS, CALENDAR_PRIORITIES, CALENDAR_PRIORITY_LABEL, CALENDAR_REMINDER_MINUTES, type CalendarPriority, type CalendarRideView, type CalendarView } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtTime, fmtWhen } from "@/lib/format";
import { Badge, Button, Notice, Select, Skeleton, Toggle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Section } from "@/components/account-hub";

type Msg = { tone: "ok" | "error"; text: string };

const PRIORITY_HINT: Record<CalendarPriority, string> = {
  ASK: "A clashing ride waits here until you choose.",
  RIDE: "Clashing rides are added anyway. Move your own event if you need to.",
  EVENT: "Clashing rides stay out of your calendar. Your booking is kept.",
};

const STATE_BADGE: Record<CalendarRideView["state"], { tone: "success" | "warning" | "neutral"; text: string }> = {
  IN_CALENDAR: { tone: "success", text: "in calendar" },
  OFF: { tone: "neutral", text: "not in calendar" },
  CLASH: { tone: "warning", text: "clash: choose" },
  EVENT_FIRST: { tone: "neutral", text: "your event first" },
  WAITING: { tone: "neutral", text: "adding…" },
};

/** Day view of the person's own Google Calendar on the day of a ride, to move a clashing event. */
const googleDay = (iso: string) => {
  const d = new Date(iso);
  return `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};

/** Google Calendar for riders and drivers: rides in a "RYDO rides" calendar of their own, with reminders and clash choices. */
export default function CalendarSettingsPage() {
  const { org, isAdmin } = useSession();
  const [v, setV] = useState<CalendarView | null>(null);
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => api<CalendarView>("GET", "/me/calendar").then(setV, (e) => setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "Could not load your calendar settings." })), []);
  useEffect(() => {
    if (!org || isAdmin) return;
    void load().then(() => {
      // Back from Google: say it worked once, then clean the address.
      if (new URLSearchParams(window.location.search).get("connected") !== "1") return;
      setMsg({ tone: "ok", text: "Google Calendar is connected. Your rides are in the “RYDO rides” calendar." });
      window.history.replaceState(null, "", window.location.pathname);
    });
  }, [org, isAdmin, load]);

  async function run(key: string, fn: () => Promise<CalendarView>, ok?: string) {
    setBusy(key);
    setMsg(undefined);
    try {
      setV(await fn());
      if (ok) setMsg({ tone: "ok", text: ok });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "That didn't work. Try again." });
    } finally {
      setBusy(null);
    }
  }

  async function startConnect() {
    setBusy("connect");
    setMsg(undefined);
    try {
      const { url } = await api<{ url: string }>("GET", "/me/calendar/connect-url");
      window.location.href = url;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? e.message : "Could not open Google." });
      setBusy(null);
    }
  }

  const save = (patch: Partial<Pick<CalendarView, "autoAdd" | "reminderMinutes" | "colorId" | "conflictPriority">>) => run("settings", () => api<CalendarView>("PATCH", "/me/calendar", patch), "Saved. Your calendar is updated.");
  const setRide = (r: CalendarRideView, included: boolean) => run(`ride${r.rideId}`, () => api<CalendarView>("PUT", `/me/calendar/rides/${r.rideId}`, { included }));
  const resolve = (r: CalendarRideView, priority: "RIDE" | "EVENT") => run(`ride${r.rideId}`, () => api<CalendarView>("POST", `/me/calendar/rides/${r.rideId}/resolve`, { priority }));

  if (!org) return <Notice tone="error">Your calendar belongs to a company account. Sign in to a company to see it.</Notice>;
  if (isAdmin) return <Notice tone="error">Google Calendar is for rider and driver accounts.</Notice>;
  if (!v) return <div className="mx-auto flex w-full max-w-4xl flex-col gap-4"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;

  const clashes = v.rides.filter((r) => r.state === "CLASH" || r.decision);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      <Section
        icon="calendar"
        tone="lime"
        title="Google Calendar"
        sub="Your rides in a calendar of their own, with a reminder before each one."
        aside={v.connected ? <span className="relative rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-ink">Connected</span> : undefined}
      >
        {!v.available ? (
          <p className="rounded-2xl bg-surface p-4 text-sm text-muted">Google Calendar is not switched on for RYDO yet. Ask RYDO support if you would like it.</p>
        ) : !v.connected ? (
          <div className="flex flex-col gap-4">
            {v.needsReconnect && <Notice tone="error">Google stopped RYDO from updating your calendar (access was taken back or expired). Connect again to keep your rides up to date.</Notice>}
            <ul className="grid gap-3 sm:grid-cols-3">
              {[
                { icon: "calendar" as const, t: "A “RYDO rides” calendar", d: "RYDO makes its own calendar in your Google account and keeps it up to date. Your other calendars are not touched." },
                { icon: "bell" as const, t: "A reminder before each ride", d: "Booked seats and rides you drive, with a pop-up reminder at the time you choose." },
                { icon: "shield" as const, t: "Only busy or free", d: "To spot clashes RYDO asks Google when you are busy. It never sees what your events are about." },
              ].map((x) => (
                <li key={x.t} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white"><Icon name={x.icon} size={17} /></span>
                  <span className="text-sm font-extrabold">{x.t}</span>
                  <span className="text-xs text-muted">{x.d}</span>
                </li>
              ))}
            </ul>
            <Button className="self-start" loading={busy === "connect"} onClick={startConnect}>
              <Icon name="calendar" size={16} /> {v.needsReconnect ? "Connect again" : "Connect Google Calendar"}
            </Button>
            <p className="text-xs text-muted">Google asks you to allow two things: a calendar RYDO manages, and your free/busy times. Tick both.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface p-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white"><Icon name="mail" size={18} /></span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-extrabold">{v.googleEmail}</span>
                <span className="text-muted">{v.lastSyncedAt ? `Last updated ${fmtWhen(v.lastSyncedAt)}` : "Not updated yet"}{v.lastError ? ` · ${v.lastError}` : ""}</span>
              </span>
              <Button variant="ghost" loading={busy === "sync"} disabled={!!busy} onClick={() => run("sync", () => api<CalendarView>("POST", "/me/calendar/sync"), "Your calendar is up to date.")}>Sync now</Button>
              <Button
                variant="ghost"
                loading={busy === "off"}
                disabled={!!busy}
                onClick={() => {
                  if (confirm("Disconnect Google Calendar? The “RYDO rides” calendar is removed from your Google account.")) void run("off", () => api<CalendarView>("DELETE", "/me/calendar"), "Disconnected. The RYDO calendar was removed from Google.");
                }}
              >
                Disconnect
              </Button>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="flex flex-col gap-4">
                <Toggle checked={v.autoAdd} onChange={(autoAdd) => save({ autoAdd })} label="Add my rides automatically" hint="New seats you book and rides you drive go in by themselves. Each ride below also has its own switch." />
                <Select id="cal-reminder" label="Remind me before each ride" value={String(v.reminderMinutes)} onChange={(e) => save({ reminderMinutes: Number(e.target.value) })}>
                  {CALENDAR_REMINDER_MINUTES.map((m) => <option key={m} value={m}>{m === 60 ? "1 hour" : `${m} minutes`} before</option>)}
                </Select>
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1.5 text-sm font-bold">Colour of your rides</legend>
                  <div className="flex flex-wrap gap-2">
                    {CALENDAR_COLORS.map((c) => (
                      <label key={c.id} title={c.label} className="cursor-pointer">
                        <input type="radio" name="cal-color" className="peer sr-only" checked={v.colorId === c.id} onChange={() => save({ colorId: c.id })} />
                        <span className="block h-8 w-8 rounded-full ring-offset-2 transition-transform peer-checked:ring-[3px] peer-checked:ring-ink peer-focus-visible:ring-[3px] peer-focus-visible:ring-lime hover:scale-110" style={{ background: c.hex }} />
                        <span className="sr-only">{c.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-sm font-bold">When a ride clashes with my own calendar</legend>
                {CALENDAR_PRIORITIES.map((p) => (
                  <label key={p} className={`flex cursor-pointer items-start gap-3 rounded-2xl border-[1.5px] p-3.5 transition-colors ${v.conflictPriority === p ? "border-ink bg-surface" : "border-line-strong hover:border-ink"}`}>
                    <input type="radio" name="cal-priority" className="mt-1 h-4 w-4 accent-[#0B1426]" checked={v.conflictPriority === p} onChange={() => save({ conflictPriority: p })} />
                    <span className="text-sm">
                      <span className="block font-extrabold">{CALENDAR_PRIORITY_LABEL[p]}</span>
                      <span className="text-muted">{PRIORITY_HINT[p]}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </div>
          </div>
        )}
      </Section>

      {v.connected && clashes.length > 0 && (
        <Section icon="alert" tone="blue" title="Clashes with your calendar" sub="You decide what comes first. Your booking stays either way.">
          <ul className="flex flex-col gap-3">
            {clashes.map((r) => (
              <li key={r.rideId} className={`flex flex-col gap-3 rounded-2xl p-4 ${r.state === "CLASH" ? "bg-[#FFEDD5]/60" : "bg-surface"} ${busy === `ride${r.rideId}` ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-extrabold">{fmtWhen(r.departAt)} · {r.title}</span>
                    <span className="text-sm text-muted">You are busy {r.busy.map((b) => `${fmtTime(b.start)}–${fmtTime(b.end)}`).join(", ")} in your own calendar.</span>
                  </span>
                  <Badge tone={STATE_BADGE[r.state].tone} dot={r.state === "CLASH"}>{STATE_BADGE[r.state].text}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="What comes first">
                  <Button variant={r.decision === "RIDE_FIRST" ? "primary" : "ghost"} className="h-9" disabled={!!busy} onClick={() => resolve(r, "RIDE")}>My ride first</Button>
                  <Button variant={r.decision === "EVENT_FIRST" ? "primary" : "ghost"} className="h-9" disabled={!!busy} onClick={() => resolve(r, "EVENT")}>My event first</Button>
                  <a href={googleDay(r.departAt)} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-sm font-extrabold underline">
                    Open my Google Calendar <Icon name="arrowRight" size={14} />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {v.connected && (
        <Section icon="route" title="Your rides" sub="The next 14 days. Switch a ride off to keep it out of your calendar.">
          {v.rides.length === 0 ? (
            <p className="text-sm text-muted">No booked seats or rides to drive yet. They show up here as soon as you have one.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {v.rides.map((r) => (
                <li key={r.rideId} className={`flex flex-wrap items-center gap-3 py-3 ${busy === `ride${r.rideId}` ? "opacity-60" : ""}`}>
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${r.role === "DRIVER" ? "bg-ink text-lime" : "bg-surface-2"}`}><Icon name={r.role === "DRIVER" ? "wheel" : "car"} size={16} /></span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-extrabold">{fmtWhen(r.departAt)}</span>
                    <span className="block truncate text-muted">{r.title}</span>
                  </span>
                  <Badge tone={STATE_BADGE[r.state].tone} dot={r.state === "CLASH"}>{STATE_BADGE[r.state].text}</Badge>
                  <label className="relative inline-flex cursor-pointer items-center">
                    <span className="sr-only">Keep {fmtWhen(r.departAt)} in my calendar</span>
                    <input type="checkbox" role="switch" className="peer sr-only" checked={r.included} disabled={!!busy} onChange={(e) => setRide(r, e.target.checked)} />
                    <span className="relative h-7 w-12 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-ink peer-checked:after:translate-x-5 peer-checked:after:bg-lime peer-focus-visible:ring-2 peer-focus-visible:ring-lime peer-focus-visible:ring-offset-2" />
                  </label>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}

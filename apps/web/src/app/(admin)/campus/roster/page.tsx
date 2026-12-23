"use client";

import { useCallback, useEffect, useState } from "react";
import { COVER_REASON_LABELS, COVER_REASONS, type CoverReason } from "@rydo/shared";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Button, EmptyState, Input, Notice, Segmented, Select, Skeleton } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { CampusGate, CampusHero, CampusModal, Tile, routeColor, useCampusRoles, useRunner } from "@/components/campus-bits";

type Bus = { id: string; number: string; plateNumber: string; seats: number };
type Person = { id: string; name: string; phone: string };
type Crew = { bus: Bus | null; driver: Person | null; attendant: Person | null };
type PoolItem<T> = T & { problems: string[]; usedOn: string[] };
type Role = "bus" | "driver" | "attendant";
interface RosterRoute {
  id: string;
  name: string;
  stops: number;
  students: number;
  regular: Crew;
  today: Crew;
  change: { reason: CoverReason; note: string | null; bus: boolean; driver: boolean; attendant: boolean; updatedAt: string } | null;
  regularProblems: string[];
  problems: string[];
  ready: boolean;
}
interface Roster {
  date: string;
  today: string;
  maxDate: string;
  holiday: string | null;
  days: { date: string; holiday: string | null; changes: number }[];
  routes: RosterRoute[];
  pool: { buses: PoolItem<Bus>[]; drivers: PoolItem<Person>[]; attendants: PoolItem<Person>[] };
}

const ROLES: { key: Role; label: string; icon: IconName; field: "busId" | "driverId" | "attendantId" }[] = [
  { key: "bus", label: "Bus", icon: "car", field: "busId" },
  { key: "driver", label: "Driver", icon: "wheel", field: "driverId" },
  { key: "attendant", label: "Attendant", icon: "user", field: "attendantId" },
];
const dayParts = (d: string) => {
  const dt = new Date(`${d}T00:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", ...o }).format(dt);
  return { weekday: f({ weekday: "short" }), day: f({ day: "numeric" }), month: f({ month: "short" }), long: f({ weekday: "long", day: "numeric", month: "long" }) };
};
const label = (role: Role, x: Bus | Person | null) => (!x ? "—" : role === "bus" ? `${(x as Bus).number} · ${(x as Bus).plateNumber}` : (x as Person).name);

/** W-05 Duty roster: cover a route for one day when the driver or attendant is on leave or the bus breaks down. */
export default function CampusRosterPage() {
  const { org } = useSession();
  const { transport } = useCampusRoles();
  const [date, setDate] = useState<string>();
  const [roster, setRoster] = useState<Roster>();
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(() => api<Roster>("GET", `/admin/campus/roster${date ? `?date=${date}` : ""}`).then(setRoster), [date]);
  const { busy, msg, setMsg, fields, run } = useRunner(load);
  useEffect(() => {
    if (org) load().catch(() => setMsg({ tone: "error", text: "Could not load the duty roster." }));
  }, [org, load, setMsg]);

  const routes = roster?.routes ?? [];
  const need = routes.filter((r) => !r.ready);
  const covered = routes.filter((r) => r.change);
  const ready = routes.filter((r) => r.ready).length;
  const free = (list: PoolItem<Bus | Person>[] | undefined) => list?.filter((x) => !x.problems.length && !x.usedOn.length).length ?? 0;
  const shown = roster ? dayParts(roster.date) : null;
  const isToday = roster && roster.date === roster.today;
  const pick = (d: string) => {
    setEditing(null);
    setMsg(undefined);
    setDate(d);
  };
  // Routes that need cover come first.
  const ordered = [...routes].sort((a, b) => Number(a.ready) - Number(b.ready));
  const colorOf = (id: string) => routeColor(routes.findIndex((r) => r.id === id));

  return (
    <CampusGate>
      <section className="flex max-w-7xl flex-col gap-6">
        <CampusHero title="Duty roster" />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <div className="flex flex-wrap items-end gap-2">
          {(roster?.days ?? Array.from({ length: 7 }, () => null)).map((d, i) =>
            !d ? (
              <Skeleton key={i} className="h-[76px] w-[68px] rounded-2xl" />
            ) : (
              <button
                key={d.date}
                type="button"
                onClick={() => pick(d.date)}
                className={`relative flex w-[68px] flex-col items-center gap-0.5 rounded-2xl px-2 py-2.5 text-center ring-1 transition-all ${
                  roster?.date === d.date ? "bg-ink text-white ring-ink shadow-soft" : d.holiday ? "bg-surface-2 text-muted ring-line" : "bg-white ring-line hover:-translate-y-0.5 hover:shadow-soft"
                }`}
                title={d.holiday ?? undefined}
              >
                <span className={`text-[11px] font-extrabold uppercase tracking-wide ${roster?.date === d.date ? "text-lime" : "text-muted"}`}>{i === 0 ? "Today" : dayParts(d.date).weekday}</span>
                <span className="text-xl font-extrabold leading-none">{dayParts(d.date).day}</span>
                <span className="text-[11px] font-bold opacity-70">{d.holiday ? "Holiday" : dayParts(d.date).month}</span>
                {d.changes > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-lime px-1 text-[11px] font-extrabold text-ink ring-2 ring-white">{d.changes}</span>}
              </button>
            ),
          )}
          {roster && (
            <label className="ml-1 flex flex-col gap-1 text-xs font-bold text-muted">
              Another day
              <input type="date" className="h-[52px] rounded-2xl bg-white px-3 text-sm font-bold text-ink ring-1 ring-line" min={roster.today} max={roster.maxDate} value={roster.date} onChange={(e) => e.target.value && pick(e.target.value)} />
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Tile icon="route" label={isToday ? "Routes ready today" : "Routes ready"} loading={!roster} value={`${ready}/${routes.length}`} tone={roster && routes.length && ready === routes.length ? "lime" : "white"} sub={shown?.long} />
          <Tile icon="alert" label="Need cover" loading={!roster} value={need.length} sub={need.length ? "Swap the bus or crew below" : "Every route can run"} tone={need.length ? "red" : "white"} delay={50} />
          <Tile icon="swap" label="Changes this day" loading={!roster} value={covered.length} sub="Parents of the route are told" delay={100} />
          <Tile icon="users" label="Free to cover" loading={!roster} value={roster ? `${free(roster.pool.drivers)} · ${free(roster.pool.attendants)} · ${free(roster.pool.buses)}` : ""} sub="Drivers · attendants · buses" delay={150} />
        </div>

        {roster?.holiday && <Notice tone="ok">{shown?.long} is a holiday ({roster.holiday}). No buses run, so there is nothing to cover.</Notice>}

        {!roster ? (
          <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-72" />)}</div>
        ) : routes.length === 0 ? (
          <EmptyState icon="route" title="No routes yet">Create routes with a regular bus and crew first, then cover them here for leave or a breakdown.</EmptyState>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {ordered.map((r) => (
              <RouteCard
                key={`${r.id}-${roster.date}`}
                r={r}
                color={colorOf(r.id)}
                roster={roster}
                canEdit={transport && !roster.holiday}
                editing={editing === r.id}
                busy={busy}
                fields={fields}
                onEdit={() => {
                  setMsg(undefined);
                  setEditing(editing === r.id ? null : r.id);
                }}
                onSave={async (body) => {
                  if (await run(() => api("PUT", `/admin/campus/roster/${r.id}`, { date: roster.date, ...body }), `${r.name} is covered on ${shown?.long}. Its parents have been told.`)) setEditing(null);
                }}
                onClear={() => run(() => api("DELETE", `/admin/campus/roster/${r.id}/${roster.date}`), `${r.name} is back to its usual crew on ${shown?.long}.`)}
              />
            ))}
          </div>
        )}
      </section>
    </CampusGate>
  );
}

function RouteCard({ r, color, roster, canEdit, editing, busy, fields, onEdit, onSave, onClear }: {
  r: RosterRoute;
  color: string;
  roster: Roster;
  canEdit: boolean;
  editing: boolean;
  busy: boolean;
  fields: Record<string, string>;
  onEdit: () => void;
  onSave: (b: { busId: string | null; driverId: string | null; attendantId: string | null; reason: CoverReason; note: string | null }) => void;
  onClear: () => void;
}) {
  const poolFor = (role: Role): PoolItem<Bus | Person>[] => (role === "bus" ? roster.pool.buses : role === "driver" ? roster.pool.drivers : roster.pool.attendants);
  // Why the regular one can't run that day (empty = fine).
  const regularIssue = (role: Role) => {
    const x = r.regular[role];
    if (!x) return [`No ${role}`];
    return poolFor(role).find((p) => p.id === x.id)?.problems ?? [];
  };
  const status = !r.ready ? { tone: "danger" as const, text: "Needs cover" } : r.change ? { tone: "info" as const, text: "Covered" } : { tone: "success" as const, text: "Ready" };

  return (
    <article className={`flex flex-col overflow-hidden rounded-[24px] bg-white shadow-soft ring-1 ${!r.ready ? "ring-danger/40" : "ring-line/70"}`}>
      <header className="flex items-center gap-3 px-5 pb-3 pt-5">
        <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-lg font-extrabold">{r.name}</span>
          <span className="text-xs text-muted">{r.students} students · {r.stops} stops</span>
        </span>
        <Badge tone={status.tone} dot>{status.text}</Badge>
      </header>

      <ul className="mx-5 flex flex-col divide-y divide-line rounded-2xl bg-surface-2 px-4">
        {ROLES.map(({ key, label: roleLabel, icon }) => {
          const swapped = r.change?.[key];
          const issue = swapped ? [] : regularIssue(key);
          return (
            <li key={key} className="flex items-center gap-3 py-3">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${swapped ? "bg-lime text-ink" : issue.length ? "bg-danger/10 text-danger" : "bg-white"}`}>
                <Icon name={icon} size={16} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-muted">{roleLabel}</span>
                <span className="truncate text-sm font-extrabold">{label(key, r.today[key])}</span>
                {swapped && <span className="truncate text-xs text-muted">instead of <s>{label(key, r.regular[key])}</s></span>}
                {!swapped && issue.length > 0 && <span className="text-xs font-bold text-danger">{issue.join(" · ")}</span>}
              </span>
              {swapped && <Badge tone="lime">Swapped</Badge>}
            </li>
          );
        })}
      </ul>

      {r.change && (
        <p className="mx-5 mt-3 flex items-start gap-2 text-xs text-muted">
          <Icon name="swap" size={14} className="mt-0.5 shrink-0" />
          <span><b className="text-ink">{COVER_REASON_LABELS[r.change.reason]}</b>{r.change.note ? ` · ${r.change.note}` : ""}</span>
        </p>
      )}
      {!r.ready && r.problems.length > 0 && (r.change || r.problems.some((p) => / also /.test(p))) && (
        <p className="mx-5 mt-3 rounded-xl bg-danger/10 px-3 py-2 text-xs font-bold text-danger">{r.problems.join(" · ")}</p>
      )}

      {canEdit && !editing && (
        <div className="flex flex-wrap gap-2 p-5 pt-4">
          <Button variant={r.ready ? "ghost" : "lime"} onClick={onEdit} disabled={busy}><Icon name="swap" size={16} />{r.change ? "Change cover" : r.ready ? "Swap for this day" : "Arrange cover"}</Button>
          {r.change && <Button variant="soft" onClick={onClear} disabled={busy}>Back to usual crew</Button>}
        </div>
      )}
      {!canEdit && <div className="pb-5" />}
      {canEdit && editing && <CampusModal title={`${r.change ? "Change cover" : "Arrange cover"} · ${r.name}`} subtitle="Only this day's crew changes; the regular route stays unchanged." onClose={onEdit}><CoverForm r={r} poolFor={poolFor} regularIssue={regularIssue} busy={busy} fields={fields} onCancel={onEdit} onSave={onSave} /></CampusModal>}
    </article>
  );
}

function CoverForm({ r, poolFor, regularIssue, busy, fields, onCancel, onSave }: {
  r: RosterRoute;
  poolFor: (role: Role) => PoolItem<Bus | Person>[];
  regularIssue: (role: Role) => string[];
  busy: boolean;
  fields: Record<string, string>;
  onCancel: () => void;
  onSave: (b: { busId: string | null; driverId: string | null; attendantId: string | null; reason: CoverReason; note: string | null }) => void;
}) {
  // Someone is free when nothing stops them that day and no other route uses them.
  const freeFor = (role: Role, x: PoolItem<Bus | Person>) => !x.problems.length && !x.usedOn.some((n) => n !== r.name);
  const start = (role: Role) => {
    const current = r.today[role]?.id ?? "";
    if (r.change?.[role] || !regularIssue(role).length) return current;
    return poolFor(role).find((x) => x.id !== r.regular[role]?.id && freeFor(role, x))?.id ?? current;
  };
  const [sel, setSel] = useState<Record<Role, string>>({ bus: start("bus"), driver: start("driver"), attendant: start("attendant") });
  const [reason, setReason] = useState<CoverReason>(r.change?.reason ?? (regularIssue("bus").length ? "BREAKDOWN" : "LEAVE"));
  const [note, setNote] = useState(r.change?.note ?? "");

  return (
    <form
      className="mt-4 flex flex-col gap-4 border-t border-line bg-surface-2/60 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ busId: sel.bus || null, driverId: sel.driver || null, attendantId: sel.attendant || null, reason, note: note.trim() || null });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {ROLES.map(({ key, label: roleLabel, field }) => {
          const regular = r.regular[key];
          return (
            <div key={key} className="flex flex-col gap-1">
              <Select id={`${r.id}-${key}`} label={roleLabel} value={sel[key]} onChange={(e) => setSel({ ...sel, [key]: e.target.value })}>
                {!regular && <option value="">Pick one</option>}
                {regular && <option value={regular.id}>Usual: {label(key, regular)}{regularIssue(key).length ? " (can't run)" : ""}</option>}
                {poolFor(key)
                  .filter((x) => x.id !== regular?.id)
                  .map((x) => {
                    const why = x.problems[0] ?? (x.usedOn.find((n) => n !== r.name) ? `on ${x.usedOn.find((n) => n !== r.name)}` : null);
                    return (
                      <option key={x.id} value={x.id} disabled={!freeFor(key, x)}>
                        {label(key, x)}{key === "bus" ? ` · ${(x as Bus).seats} seats` : ""}{why ? ` — ${why}` : " — free"}
                      </option>
                    );
                  })}
              </Select>
              {fields[field] && <span className="text-xs font-bold text-danger">{fields[field]}</span>}
            </div>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-bold">Why</span>
          <Segmented label="Reason" value={reason} onChange={setReason} options={COVER_REASONS.map((v) => ({ value: v, label: COVER_REASON_LABELS[v] }))} />
        </div>
        <Input id={`${r.id}-note`} label="Note (optional)" placeholder="e.g. Mahesh on sick leave" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="text-xs text-muted">Only this day changes. The usual crew stays on the route, and the parents of {r.name} get a message.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}><Icon name="check" size={16} />Save cover</Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}

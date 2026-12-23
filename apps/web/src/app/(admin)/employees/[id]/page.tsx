"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { EMPLOYEE_ROLES, isAdminAccount, JOIN_METHOD_LABEL, MEMBER_PAUSE_LABEL, type JoinMethod, type MemberPauseFeature, type OrgRoleName, ROLE_LABELS } from "@rydo/shared";
import { api, apiWithMeta, RequestError } from "@/lib/api";
import { actionLabel, type AuditRow } from "@/lib/platform-types";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import { Badge, Button, Card, Input, Notice, Skeleton, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Pause { on: boolean; since: string | null; until: string | null }
interface Person {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  status: "PENDING" | "ACTIVE" | "REJECTED" | "SUSPENDED" | "LEFT";
  roles: OrgRoleName[];
  team: { id: string; name: string } | null;
  joinedVia: JoinMethod;
  joinedAt: string;
  decidedAt: string | null;
  isMe: boolean;
  work: { employeeId: string | null; designation: string | null; office: string | null; managerName: string | null; managerEmail: string | null; idType: string | null; idLast4: string | null };
  driver: {
    status: string;
    verifiedAt: string | null;
    licenseClass: string | null;
    drivingSince: number | null;
    vehicles: { id: string; type: "CAR" | "BIKE"; carType: "HATCHBACK" | "SEDAN" | "SUV" | null; make: string; model: string; color: string; plateNumber: string; seats: number; hasAc: boolean; fuelType: string | null; year: number | null; check: string; isDefault: boolean }[];
  } | null;
  numbers: { ridesOffered: number; ridesCompleted: number; tripsTaken: number; noShows: number; driverRatings: number; driverRating: number | null; riderRating: number | null; lastDrove: string | null; lastRode: string | null };
  pauses: { offer: Pause; book: Pause; reason: string | null };
  blockedByRydo: { since: string; until: string | null } | null;
}
interface Team { id: string; name: string }

const ROLE_LABEL: Record<OrgRoleName, string> = ROLE_LABELS;
const CAR_TYPE = { HATCHBACK: "Hatchback", SEDAN: "Sedan", SUV: "SUV" } as const;
const STATUS_TONE = { ACTIVE: "success", SUSPENDED: "warning", PENDING: "ink", REJECTED: "neutral", LEFT: "neutral" } as const;
const DAYS = [1, 3, 7, 14, 30] as const;

/** One employee, for HR and the Org admin: details, team, roles, ride access and account. */
export default function EmployeePage() {
  const { id } = useParams<{ id: string }>();
  const { org, can } = useSession();
  const allowed = can("ORG_ADMIN", "HR_ADMIN");
  const orgAdmin = can("ORG_ADMIN");
  const [p, setP] = useState<Person>();
  const [teams, setTeams] = useState<Team[]>([]);
  const [offices, setOffices] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  /** Bumped after each change here, so the History list reloads with it. */
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    if (!org || !allowed) return;
    Promise.all([api<Person>("GET", `/admin/members/${id}`), api<Team[]>("GET", "/admin/departments"), api<{ name: string }[]>("GET", "/admin/offices")]).then(
      ([person, t, o]) => {
        setP(person);
        setTeams(t);
        setOffices([...new Set(o.map((x) => x.name))]);
      },
      (e) => (e instanceof RequestError && e.status === 404 ? setMissing(true) : setMsg({ tone: "error", text: "Could not load this employee." })),
    );
  }, [org, allowed, id]);

  /** Runs a change; most answers are the updated person, others are followed by a fresh load. */
  const run = useCallback(
    async (key: string, fn: () => Promise<unknown>, ok: string) => {
      setBusy(key);
      setMsg(undefined);
      try {
        const out = await fn();
        setP(out && typeof out === "object" && "pauses" in out ? (out as Person) : await api<Person>("GET", `/admin/members/${id}`));
        setMsg({ tone: "ok", text: ok });
        setChanges((c) => c + 1);
        return true;
      } catch (e) {
        setMsg({ tone: "error", text: e instanceof RequestError ? (e.fields ? Object.values(e.fields)[0] : e.message) : "That didn't work. Try again." });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [id],
  );

  if (!org) return <p className="text-muted">Choose a company first.</p>;
  if (!allowed) return <Notice tone="error">Only HR and the Org admin can open employee pages.</Notice>;
  if (missing) return <Notice tone="error">This employee is not in your company.</Notice>;
  if (!p) return <div className="flex w-full flex-col gap-4"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;

  const admin = isAdminAccount(p.roles);
  const name = p.name ?? p.email;
  const n = p.numbers;

  return (
    <section className="flex w-full flex-col gap-5">
      <Link href="/employees" className="flex w-fit items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"><Icon name="arrowLeft" size={15} /> Employees</Link>

      <div className="flex flex-wrap items-center gap-4 rounded-[26px] bg-ink p-5 text-white">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-lime text-xl font-extrabold text-ink">{name.split(" ").map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-extrabold">{name} <Badge tone={STATUS_TONE[p.status]}>{p.status.toLowerCase()}</Badge></h1>
          <p className="text-sm text-[#B8C2D6]">{p.email}{p.phone ? ` · +91 ${p.phone}` : ""}</p>
          <p className="mt-1 text-sm text-[#B8C2D6]">{p.roles.map((r) => ROLE_LABEL[r]).join(", ")} · {p.team?.name ?? "No team"} · {JOIN_METHOD_LABEL[p.joinedVia]} · since {fmtWhen(p.joinedAt)}</p>
        </div>
      </div>

      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
      {p.blockedByRydo && <Notice tone="error">RYDO support blocked this person{p.blockedByRydo.until ? ` until ${fmtWhen(p.blockedByRydo.until)}` : ""}. Only RYDO can lift it.</Notice>}
      {(p.pauses.offer.on || p.pauses.book.on) && (
        <p className="flex flex-wrap items-center gap-2 rounded-2xl bg-warning/10 px-4 py-3 text-sm font-semibold">
          <Icon name="alert" size={18} />
          Paused: {[p.pauses.offer.on && "offering rides", p.pauses.book.on && "booking rides"].filter(Boolean).join(" and ")}. {p.pauses.reason && `Reason: ${p.pauses.reason}`}
        </p>
      )}

      {!admin && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            ["Rides offered", n.ridesOffered, `${n.ridesCompleted} completed`],
            ["Trips taken", n.tripsTaken, n.lastRode ? `last ${fmtWhen(n.lastRode)}` : "none yet"],
            ["As a driver", n.driverRating != null ? `★ ${n.driverRating}` : "—", `${n.driverRatings} ratings`],
            ["As a rider", n.riderRating != null ? `★ ${n.riderRating}` : "—", "average rating"],
            ["No-shows", n.noShows, "as a rider"],
          ].map(([k, v, sub]) => (
            <div key={k} className="flex flex-col gap-0.5 rounded-[22px] bg-white p-4 shadow-soft ring-1 ring-line/70">
              <span className="text-base font-extrabold text-ink/80">{k}</span>
              <span className="text-3xl font-extrabold tabular-nums">{v}</span>
              <span className="text-sm font-semibold text-muted">{sub}</span>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <WorkDetails person={p} offices={offices} busy={busy === "details"} onSave={(b) => run("details", () => api("PATCH", `/admin/members/${p.id}/details`, b), "Details saved.")} />

        <div className="flex flex-col gap-5">
          <Card title="Team and Roles" icon="layers" tone="blue" className="flex flex-col gap-4 p-5">
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              Team
              <select
                className={`${fieldClass} px-3`}
                disabled={!!busy}
                value={p.team?.id ?? ""}
                onChange={(e) => run("team", () => api("PATCH", `/admin/members/${p.id}`, { departmentId: e.target.value || null }), "Team changed.")}
              >
                <option value="">No team</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <Roles person={p} orgAdmin={orgAdmin} busy={busy === "roles"} onSave={(roles) => run("roles", () => api("PATCH", `/admin/members/${p.id}/roles`, { roles }), "Roles saved.")} />
          </Card>

          {!admin && p.status === "ACTIVE" && !p.isMe && (
            <RideAccess person={p} busy={busy} run={run} />
          )}
        </div>
      </div>

      {p.driver && <Driving driver={p.driver} />}

      <EmployeeHistory key={changes} memberId={p.id} />

      {!p.isMe && (p.status === "ACTIVE" || p.status === "SUSPENDED") && (
        <Card title="Account" sub="Suspending removes all access to RYDO at once. Ride history is kept." icon="shield" tone="orange" className="flex flex-wrap items-center justify-between gap-3 p-5">
          <span className="text-sm text-muted">{p.status === "ACTIVE" ? "To stop only riding or driving for a while, use Ride access instead." : "Reactivating restores their access."}</span>
          {p.status === "ACTIVE" ? (
            <Button variant="danger" loading={busy === "suspend"} disabled={!!busy} onClick={() => confirm(`Suspend ${name}? They lose access to RYDO at once.`) && run("suspend", () => api("POST", `/admin/members/${p.id}/suspend`), `${name} is suspended.`)}>Suspend</Button>
          ) : (
            <Button loading={busy === "reactivate"} disabled={!!busy || !!p.blockedByRydo} onClick={() => run("reactivate", () => api("POST", `/admin/members/${p.id}/reactivate`), `${name} is active again.`)}>Reactivate</Button>
          )}
        </Card>
      )}
    </section>
  );
}

type DetailsBody = { name?: string; employeeId?: string; designation?: string; office?: string; managerName?: string; managerEmail?: string };

function WorkDetails({ person: p, offices, busy, onSave }: { person: Person; offices: string[]; busy: boolean; onSave: (b: DetailsBody) => Promise<boolean> }) {
  const start = { name: p.name ?? "", employeeId: p.work.employeeId ?? "", designation: p.work.designation ?? "", office: p.work.office ?? "", managerName: p.work.managerName ?? "", managerEmail: p.work.managerEmail ?? "" };
  const [f, setF] = useState(start);
  const changed = (Object.keys(f) as (keyof typeof f)[]).filter((k) => f[k].trim() !== start[k]);
  const officeChoices = f.office && !offices.includes(f.office) ? [...offices, f.office] : offices;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Card title="Work Details" sub="What your company keeps about this person. Changes are logged." icon="user" tone="lime">
      <form
        className="grid gap-4 p-5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave(Object.fromEntries(changed.map((k) => [k, f[k].trim()])));
        }}
      >
        <div className="sm:col-span-2"><Input id="d-name" label="Full name" value={f.name} onChange={set("name")} /></div>
        <Input id="d-emp" label="Employee ID" value={f.employeeId} onChange={set("employeeId")} />
        <Input id="d-des" label="Job title" value={f.designation} onChange={set("designation")} />
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Office
          <select className={`${fieldClass} px-3`} value={f.office} onChange={set("office")}>
            <option value="">Not set</option>
            {officeChoices.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <div className="flex flex-col gap-1.5 text-sm">
          <span className="font-bold">ID proof</span>
          <span className="flex h-11 items-center rounded-2xl bg-surface px-3 text-muted">{p.work.idLast4 ? `${p.work.idType ?? "ID"} ending ${p.work.idLast4}` : "Not given"}</span>
        </div>
        <Input id="d-mgr" label="Manager name" value={f.managerName} onChange={set("managerName")} />
        <Input id="d-mgre" label="Manager email" type="email" value={f.managerEmail} onChange={set("managerEmail")} />
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" loading={busy} disabled={changed.length === 0}>Save details</Button>
          {changed.length > 0 && <Button type="button" variant="ghost" onClick={() => setF(start)}>Undo</Button>}
        </div>
      </form>
    </Card>
  );
}

/** Rider and driver for employee accounts; admin accounts show their role read-only. HR may only give or take Support. */
function Roles({ person: p, orgAdmin, busy, onSave }: { person: Person; orgAdmin: boolean; busy: boolean; onSave: (roles: OrgRoleName[]) => Promise<boolean> }) {
  const [roles, setRoles] = useState<OrgRoleName[]>(p.roles);
  const changed = roles.length !== p.roles.length || roles.some((r) => !p.roles.includes(r));
  if (isAdminAccount(p.roles))
    return (
      <p className="rounded-2xl bg-surface p-3 text-sm text-muted">
        <span className="font-extrabold text-ink">{p.roles.map((r) => ROLE_LABEL[r]).join(", ")}</span> · an admin account, so it does not ride or drive.
      </p>
    );
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-bold">Roles</legend>
      <div className="flex flex-col gap-2">
        {EMPLOYEE_ROLES.map((r) => (
          <label key={r} className={`flex items-center gap-3 text-sm font-bold ${orgAdmin ? "" : "opacity-50"}`}>
            <input type="checkbox" className="h-5 w-5 accent-[#0B1426]" checked={roles.includes(r)} disabled={!orgAdmin || busy} onChange={() => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r])} />
            {ROLE_LABEL[r]}
            <span className="font-normal text-muted">{r === "RIDER" ? "books seats in colleagues' cars" : "offers rides (after HR verifies the driver)"}</span>
          </label>
        ))}
      </div>
      {!orgAdmin && <p className="text-sm text-muted">Only your Org admin changes these roles.</p>}
      {changed && <Button className="self-start" loading={busy} disabled={roles.length === 0} onClick={() => void onSave(roles)}>Save roles</Button>}
    </fieldset>
  );
}

/** Pause offering or booking rides for a few days, or until lifted. The person is emailed. */
function RideAccess({ person: p, busy, run }: { person: Person; busy: string | null; run: (key: string, fn: () => Promise<unknown>, ok: string) => Promise<boolean> }) {
  const [feature, setFeature] = useState<MemberPauseFeature>(p.pauses.offer.on ? "BOOK" : "OFFER");
  const [days, setDays] = useState<string>("7");
  const [reason, setReason] = useState("");
  const row = (f: MemberPauseFeature, pause: Pause) => (
    <li key={f} className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="min-w-0 flex-1">
        <b className="block">{MEMBER_PAUSE_LABEL[f]}</b>
        <span className="text-sm text-muted">{pause.on ? (pause.until ? `Paused until ${fmtWhen(pause.until)}` : "Paused until you lift it") : "Allowed"}</span>
      </span>
      {pause.on ? (
        <Button variant="ghost" className="h-9" loading={busy === `resume-${f}`} disabled={!!busy} onClick={() => run(`resume-${f}`, () => api("POST", `/admin/members/${p.id}/resume`, { feature: f }), `${MEMBER_PAUSE_LABEL[f]} is allowed again.`)}>Lift pause</Button>
      ) : (
        <Badge tone="success">on</Badge>
      )}
    </li>
  );
  const free = (["OFFER", "BOOK"] as const).filter((f) => !(f === "OFFER" ? p.pauses.offer.on : p.pauses.book.on));

  return (
    <Card title="Ride Access" sub="Stop offering or booking rides for a while, without suspending the account." icon="ban" tone="orange" className="flex flex-col gap-3 p-5">
      <ul className="flex flex-col divide-y divide-line">{row("OFFER", p.pauses.offer)}{row("BOOK", p.pauses.book)}</ul>
      {free.length > 0 && (
        <form
          className="flex flex-col gap-3 border-t border-line pt-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = free.includes(feature) ? feature : free[0];
            if (await run("pause", () => api("POST", `/admin/members/${p.id}/pause`, { feature: f, days: days === "lift" ? null : Number(days), reason: reason.trim() }), `${MEMBER_PAUSE_LABEL[f]} is paused. We emailed ${p.name ?? p.email}.`)) setReason("");
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              Pause
              <select className={`${fieldClass} px-3`} value={free.includes(feature) ? feature : free[0]} onChange={(e) => setFeature(e.target.value as MemberPauseFeature)}>
                {free.map((f) => <option key={f} value={f}>{MEMBER_PAUSE_LABEL[f]}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              For
              <select className={`${fieldClass} px-3`} value={days} onChange={(e) => setDays(e.target.value)}>
                {DAYS.map((d) => <option key={d} value={String(d)}>{d} {d === 1 ? "day" : "days"}</option>)}
                <option value="lift">Until I lift it</option>
              </select>
            </label>
          </div>
          <Input id="p-reason" label="Reason (they see it in the email)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" variant="danger" className="self-start" loading={busy === "pause"} disabled={!!busy || reason.trim().length < 5}>Pause</Button>
        </form>
      )}
    </Card>
  );
}

/** "managerEmail" → "Manager email". */
const fieldLabel = (k: string) => (k.charAt(0).toUpperCase() + k.slice(1).replace(/([A-Z])/g, " $1").toLowerCase()).replace(/ id$/, " ID");
const VALUE_WORD: Record<string, string> = { ACTIVE: "Active", SUSPENDED: "Suspended", PENDING: "Waiting for approval", REJECTED: "Rejected", LEFT: "Left", OFFER: "Offering rides", BOOK: "Booking rides" };
const show = (v: unknown) => (v == null || v === "" ? "—" : Array.isArray(v) ? v.join(", ") || "—" : typeof v === "object" ? JSON.stringify(v) : VALUE_WORD[String(v)] ?? String(v));

/** What changed, field by field: "Status: Active → Suspended". */
function Changes({ before, after }: { before: unknown; after: unknown }) {
  const b = before && typeof before === "object" ? (before as Record<string, unknown>) : {};
  const a = after && typeof after === "object" ? (after as Record<string, unknown>) : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  if (keys.length === 0) return null;
  return (
    <dl className="mt-2 grid gap-1.5 text-sm">
      {keys.map((k) => (
        <div key={k} className="flex flex-wrap gap-x-2">
          <dt className="font-bold text-muted">{fieldLabel(k)}:</dt>
          <dd className="break-all font-semibold">
            {k in b && <><span className="text-muted line-through">{show(b[k])}</span> → </>}
            {show(a[k])}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Everything that changed about this one person: approvals, team, roles, details, pauses, driver checks. */
function EmployeeHistory({ memberId }: { memberId: string }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const query = useCallback((before?: string) => apiWithMeta<AuditRow[], { next: string | null }>("GET", `/admin/audit?memberId=${memberId}&limit=20${before ? `&before=${before}` : ""}`), [memberId]);
  useEffect(() => {
    query().then((r) => (setRows(r.data), setNext(r.meta.next)), () => setRows([]));
  }, [query]);

  return (
    <Card title="History" sub="Every change about this person, newest first. It can't be edited or deleted." icon="clock" tone="blue" className="flex flex-col gap-3 p-5">
      {rows === null && <Skeleton className="h-24" />}
      {rows?.length === 0 && <p className="text-base text-muted">No changes recorded yet.</p>}
      {rows && rows.length > 0 && (
        <ol className="relative flex flex-col gap-4 border-l-2 border-line pl-5">
          {rows.map((r) => (
            <li key={r.id} className="relative">
              <span aria-hidden="true" className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-ink" />
              <p className="flex flex-wrap items-baseline gap-x-2 text-base">
                <span className="font-extrabold">{actionLabel(r.action)}</span>
                <span className="text-sm text-muted">by {r.actor?.name ?? "System"} · {fmtWhen(r.createdAt)}</span>
              </p>
              <Changes before={r.before} after={r.after} />
            </li>
          ))}
        </ol>
      )}
      {next && (
        <Button
          variant="ghost"
          className="self-start"
          loading={more}
          onClick={async () => {
            setMore(true);
            try {
              const r = await query(next);
              setRows((x) => [...(x ?? []), ...r.data]);
              setNext(r.meta.next);
            } finally {
              setMore(false);
            }
          }}
        >
          Show older changes
        </Button>
      )}
    </Card>
  );
}

function Driving({ driver: d }: { driver: NonNullable<Person["driver"]> }) {
  return (
    <Card title="Driving" sub={`Driver ${d.status.toLowerCase()}${d.verifiedAt ? ` · verified ${fmtWhen(d.verifiedAt)}` : ""}${d.drivingSince ? ` · driving since ${d.drivingSince}` : ""}${d.licenseClass ? ` · licence ${d.licenseClass}` : ""}`} icon="car" tone="violet">
      {d.vehicles.length === 0 ? (
        <p className="p-5 text-sm text-muted">No vehicle added yet.</p>
      ) : (
        <ul className="grid gap-3 p-5 sm:grid-cols-2">
          {d.vehicles.map((v) => (
            <li key={v.id} className="flex flex-col gap-1 rounded-2xl bg-surface p-4 text-sm">
              <span className="flex flex-wrap items-center gap-2 font-extrabold">
                {v.make} {v.model}
                {v.isDefault && <Badge tone="lime">main</Badge>}
                <Badge tone={v.check === "VERIFIED" ? "success" : "warning"}>{v.check === "VERIFIED" ? "checked" : v.check.toLowerCase()}</Badge>
              </span>
              <span className="text-muted">
                {v.type === "CAR" ? (v.carType ? CAR_TYPE[v.carType] : "Car") : "Bike"} · {v.color} · {v.plateNumber}
              </span>
              <span className="text-muted">
                {v.seats} passenger {v.seats === 1 ? "seat" : "seats"}{v.hasAc ? " · AC" : ""}{v.fuelType ? ` · ${v.fuelType.toLowerCase()}` : ""}{v.year ? ` · ${v.year}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

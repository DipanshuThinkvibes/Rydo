"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, apiWithMeta, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Button, Card, Input, Notice, PageHeader, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Office {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}
interface Team {
  id: string;
  name: string;
  members: number;
}
interface Member {
  id: string;
  name: string;
  email: string;
  status: string;
  roles: string[];
  registration: { designation: string | null; office: string | null } | null;
}

/** "none" = the people without a team. */
const NO_TEAM = "none";

export default function StructurePage() {
  const { org, can } = useSession();
  const editTeams = can("ORG_ADMIN", "HR_ADMIN");
  const [offices, setOffices] = useState<Office[]>();
  const [office, setOffice] = useState(""); // "" = all offices
  const [teams, setTeams] = useState<Team[]>();
  const [noTeam, setNoTeam] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [teamName, setTeamName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string }>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState(false);

  const loadTeams = useCallback(
    () =>
      apiWithMeta<Team[], { noTeam: number }>("GET", `/admin/departments${office ? `?office=${encodeURIComponent(office)}` : ""}`).then((r) => {
        setTeams(r.data);
        setNoTeam(r.meta.noTeam);
      }),
    [office],
  );
  useEffect(() => {
    if (org) api<Office[]>("GET", "/admin/offices").then(setOffices, () => setMsg({ tone: "error", text: "Could not load offices." }));
  }, [org]);
  useEffect(() => {
    if (org) loadTeams().catch(() => setMsg({ tone: "error", text: "Could not load teams." }));
  }, [org, loadTeams]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setFields({});
    setMsg(undefined);
    try {
      await fn();
      await loadTeams();
      setMsg({ tone: "ok", text: ok });
      return true;
    } catch (e) {
      if (e instanceof RequestError) {
        setFields(e.fields ?? {});
        setMsg({ tone: "error", text: e.message });
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!org) return <p className="text-muted">Choose a company first.</p>;

  const pick = (name: string) => {
    setOffice(name);
    setOpen(null);
  };
  const total = (teams ?? []).reduce((s, t) => s + t.members, 0) + noTeam;

  return (
    <section className="flex w-full flex-col gap-6">
      <PageHeader title="Offices & Teams" sub="Pick an office to see its teams and people. Teams group employees for reports and driver auto-accept; RYDO sees the same teams." />
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-extrabold">Offices</h2>
          <span className="text-sm text-muted">Set up by RYDO. To add or move an office, ask <Link href="/company/support?type=COMPANY_DETAILS" className="font-bold underline">RYDO support</Link>.</span>
        </div>
        {offices === undefined ? (
          <Skeleton className="h-16" />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Show teams for">
            <OfficeChoice selected={office === ""} onPick={() => pick("")} title="All offices" sub={`${offices.length} ${offices.length === 1 ? "office" : "offices"}`} />
            {offices.map((o) => (
              <OfficeChoice
                key={o.id}
                selected={office === o.name}
                onPick={() => pick(o.name)}
                title={<>{o.name} {o.isDefault && <Badge tone="success">main</Badge>}</>}
                sub={o.address}
                map={`https://www.google.com/maps?q=${o.lat},${o.lng}`}
              />
            ))}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-extrabold">Teams{office ? ` in ${office}` : ""}</h2>
          {teams && <span className="text-sm text-muted">{total} {total === 1 ? "person" : "people"} · {teams.length} {teams.length === 1 ? "team" : "teams"}</span>}
        </div>
        {office && <p className="-mt-2 text-sm text-muted">Counts people who gave this office when they joined or were added.</p>}
        {teams === undefined ? (
          <Skeleton className="h-40" />
        ) : teams.length === 0 && noTeam === 0 ? (
          <p className="text-sm text-muted">No teams yet. Add the first one below.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {[...teams, ...(noTeam ? [{ id: NO_TEAM, name: "No team", members: noTeam }] : [])].map((t) => (
              <li key={t.id} className="flex flex-col">
                <div className="flex flex-wrap items-center gap-3 py-3">
                  {renaming?.id === t.id ? (
                    <form
                      className="flex flex-1 gap-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (await run(() => api("PATCH", `/admin/departments/${t.id}`, { name: renaming.name }), "Team renamed.")) setRenaming(undefined);
                      }}
                    >
                      <label htmlFor={`rename-${t.id}`} className="sr-only">New name</label>
                      <input id={`rename-${t.id}`} autoFocus value={renaming.name} onChange={(e) => setRenaming({ id: t.id, name: e.target.value })} className="h-10 flex-1 rounded-xl border-[1.5px] border-line-strong px-3 text-sm font-semibold" />
                      <Button type="submit" disabled={busy}>Save</Button>
                      <Button type="button" variant="ghost" onClick={() => setRenaming(undefined)}>Cancel</Button>
                    </form>
                  ) : (
                    <>
                      <button type="button" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        <Icon name="arrowRight" size={14} className={`shrink-0 text-muted transition-transform ${open === t.id ? "rotate-90" : ""}`} />
                        <span className={`font-extrabold ${t.id === NO_TEAM ? "text-muted" : ""}`}>{t.name}</span>
                        <Badge tone={t.members ? "ink" : "neutral"}>{t.members} {t.members === 1 ? "person" : "people"}</Badge>
                      </button>
                      {editTeams && t.id !== NO_TEAM && (
                        <>
                          <Button variant="ghost" onClick={() => setRenaming({ id: t.id, name: t.name })}>Rename</Button>
                          <Button variant="ghost" disabled={busy} onClick={() => confirm(`Delete ${t.name}? Its people will have no team.`) && run(() => api("DELETE", `/admin/departments/${t.id}`), "Team deleted.")}>
                            Delete
                          </Button>
                        </>
                      )}
                    </>
                  )}
                </div>
                {open === t.id && <TeamPeople team={t.id} office={office} />}
              </li>
            ))}
          </ul>
        )}
        {editTeams && (
          <form
            className="flex flex-wrap items-end gap-3 border-t border-line pt-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run(() => api("POST", "/admin/departments", { name: teamName }), "Team added.")) setTeamName("");
            }}
          >
            <div className="flex-[1_1_240px]">
              <Input id="d-name" label="New team" placeholder="e.g. Engineering" required value={teamName} onChange={(e) => setTeamName(e.target.value)} error={fields.name} />
            </div>
            <Button type="submit" disabled={busy}>Add team</Button>
          </form>
        )}
      </Card>
    </section>
  );
}

function OfficeChoice({ selected, onPick, title, sub, map }: { selected: boolean; onPick: () => void; title: React.ReactNode; sub: string; map?: string }) {
  return (
    <div className={`flex items-start gap-3 rounded-2xl p-3 ring-1 transition-colors ${selected ? "bg-ink text-white ring-ink" : "bg-surface ring-line hover:ring-ink"}`}>
      <button type="button" role="radio" aria-checked={selected} onClick={onPick} className="flex min-w-0 flex-1 flex-col text-left">
        <span className="font-extrabold">{title}</span>
        <span className={`truncate text-xs ${selected ? "text-[#B8C2D6]" : "text-muted"}`}>{sub}</span>
      </button>
      {map && <a href={map} target="_blank" rel="noreferrer" className={`shrink-0 text-xs font-bold underline ${selected ? "text-lime" : ""}`}>Map</a>}
    </div>
  );
}

/** The people of one team (or of no team), in the chosen office. Each opens their employee page. */
function TeamPeople({ team, office }: { team: string; office: string }) {
  const [rows, setRows] = useState<Member[] | null>(null);
  useEffect(() => {
    const q = new URLSearchParams({ team });
    if (office) q.set("office", office);
    api<Member[]>("GET", `/admin/members?${q}`).then((r) => setRows(r.filter((m) => m.status === "ACTIVE" || m.status === "SUSPENDED")), () => setRows([]));
  }, [team, office]);
  if (rows === null) return <Skeleton className="mb-3 h-16" />;
  if (rows.length === 0) return <p className="mb-3 rounded-2xl bg-surface p-3 text-sm text-muted">Nobody here yet. Set a person&apos;s team on their employee page, or import a file with a Team column.</p>;
  return (
    <ul className="mb-3 grid gap-2 sm:grid-cols-2">
      {rows.map((m) => (
        <li key={m.id}>
          <Link href={`/employees/${m.id}`} className="flex items-center gap-3 rounded-2xl bg-surface p-3 transition-colors hover:bg-surface-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink text-xs font-extrabold text-lime">{m.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-extrabold">{m.name} {m.status === "SUSPENDED" && <Badge tone="warning">suspended</Badge>}</span>
              <span className="block truncate text-sm text-muted">{[m.registration?.designation, m.registration?.office, m.roles.includes("DRIVER") ? "Driver" : null].filter(Boolean).join(" · ") || m.email}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import type { Place } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { Badge, Button, Card, Input, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";
import { MapView } from "@/components/map/map-view";
import { PlaceField } from "@/components/trip-bits";

interface Office { id: string; name: string; address: string; lat: number; lng: number; isDefault: boolean }
interface Team { id: string; name: string; members: number }
type Msg = { tone: "ok" | "error"; text: string } | undefined;

/** The RYDO Super Admin sets up a client's offices (areas on the map) and teams. Nobody at the company can change them. */
export function ClientStructure({ orgId }: { orgId: string }) {
  const base = `/admin/platform/organizations/${orgId}`;
  const [offices, setOffices] = useState<Office[] | null>(null);
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [officeName, setOfficeName] = useState("");
  const [spot, setSpot] = useState<Place | null>(null);
  const [team, setTeam] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(() => Promise.all([api<Office[]>("GET", `${base}/offices`).then(setOffices), api<Team[]>("GET", `${base}/departments`).then(setTeams)]), [base]);
  useEffect(() => {
    load().catch(() => setMsg({ tone: "error", text: "Could not load offices and teams." }));
  }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(undefined);
    try {
      await fn();
      await load();
      setMsg({ tone: "ok", text: ok });
      return true;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RequestError ? (e.fields ? Object.values(e.fields)[0] : e.message) : "That did not work." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addOffice(e: React.FormEvent) {
    e.preventDefault();
    if (!spot) return setMsg({ tone: "error", text: "Search the address or pin it on the map." });
    const name = officeName.trim() || spot.label.split(",")[0];
    if (await run(() => api("POST", `${base}/offices`, { name, address: spot.label, lat: spot.lat, lng: spot.lng, isDefault: !offices?.length }), `${name} added.`)) {
      setOfficeName("");
      setSpot(null);
      setAdding(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon name="building" size={18} /> Office locations <Badge tone="neutral">{offices?.length ?? 0}</Badge></h2>
          {!adding && <Button variant="soft" className="h-9" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Add area</Button>}
        </div>
        {adding && (
          <form onSubmit={addOffice} className="flex animate-rise flex-col gap-3 rounded-2xl border border-line p-3">
            <Input id="cs-office" label="Office name" placeholder="Head office" value={officeName} onChange={(e) => setOfficeName(e.target.value)} />
            <PlaceField label="Address" value={spot} onChange={setSpot} offices={[]} />
            <div className="flex gap-2"><Button type="submit" loading={busy}>Add office</Button><Button type="button" variant="ghost" onClick={() => { setAdding(false); setSpot(null); }}>Cancel</Button></div>
          </form>
        )}
        {offices && offices.length > 0 && <MapView markers={offices.map((o) => ({ id: o.id, at: o, kind: "office" as const, title: o.name }))} className="h-56" />}
        {offices?.length === 0 && !adding && <p className="rounded-2xl bg-surface p-4 text-sm text-muted">No offices yet. Add the company&apos;s office areas so employees can pick them as pickup and drop.</p>}
        <ul className="flex flex-col gap-2 text-sm">
          {offices?.map((o) => (
            <li key={o.id} className="flex items-center gap-3 rounded-2xl bg-surface p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white"><Icon name="building" size={15} /></span>
              <span className="min-w-0 flex-1"><span className="flex items-center gap-2 font-extrabold">{o.name}{o.isDefault && <Badge tone="lime">main</Badge>}</span><span className="block truncate text-muted">{o.address}</span></span>
              {!o.isDefault && <Button variant="ghost" className="h-8 px-3 text-xs" disabled={busy} onClick={() => run(() => api("PATCH", `${base}/offices/${o.id}`, { name: o.name, address: o.address, lat: o.lat, lng: o.lng, isDefault: true }), `${o.name} is the main office now.`)}>Make main</Button>}
              <button type="button" aria-label={`Delete ${o.name}`} disabled={busy} onClick={() => confirm(`Delete ${o.name}?`) && run(() => api("DELETE", `${base}/offices/${o.id}`), "Office deleted.")} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-white hover:text-danger"><Icon name="x" size={15} /></button>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon name="layers" size={18} /> Teams <Badge tone="neutral">{teams?.length ?? 0}</Badge></h2>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (team.trim() && (await run(() => api("POST", `${base}/departments`, { name: team.trim() }), `${team.trim()} added.`))) setTeam("");
          }}
        >
          <input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Add a team, e.g. Engineering" maxLength={80} aria-label="New team name" className="h-11 min-w-0 flex-1 rounded-2xl border-[1.5px] border-line-strong bg-white px-4 text-sm font-semibold outline-none focus:border-ink" />
          <Button type="submit" loading={busy} disabled={!team.trim()}>Add</Button>
        </form>
        {teams?.length === 0 && <p className="rounded-2xl bg-surface p-4 text-sm text-muted">No teams yet. HR puts employees in teams; drivers can auto-accept their own team.</p>}
        <ul className="flex flex-col gap-2 text-sm">
          {teams?.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-surface p-3">
              {renaming?.id === t.id ? (
                <form className="flex flex-1 gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api("PATCH", `${base}/departments/${t.id}`, { name: renaming.name }), "Team renamed.")) setRenaming(null); }}>
                  <input autoFocus value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} aria-label="Team name" className="h-9 min-w-0 flex-1 rounded-xl border border-line-strong bg-white px-3 font-semibold" />
                  <Button type="submit" className="h-9">Save</Button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 font-extrabold">{t.name} <span className="font-semibold text-muted">· {t.members} {t.members === 1 ? "person" : "people"}</span></span>
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => setRenaming({ id: t.id, name: t.name })}>Rename</Button>
                  <button type="button" aria-label={`Delete ${t.name}`} disabled={busy} onClick={() => confirm(`Delete ${t.name}? Its people will have no team.`) && run(() => api("DELETE", `${base}/departments/${t.id}`), "Team deleted.")} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-white hover:text-danger"><Icon name="x" size={15} /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>
      {msg && <div className="lg:col-span-2"><Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice></div>}
    </div>
  );
}

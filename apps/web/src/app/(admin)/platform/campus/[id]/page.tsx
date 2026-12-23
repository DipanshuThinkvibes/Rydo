"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CAMPUS_ADD_ONS, CAMPUS_ADD_ON_INFO, ORG_KIND_LABELS, type CampusAddOn } from "@rydo/shared";
import { api } from "@/lib/api";
import { STATE_LABEL, dayLabel, leftLabel, stateTone } from "@/lib/licenses";
import { LicenseControls } from "@/components/license-actions";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { StatTile, useRunner, type Institute } from "@/components/campus-bits";

type Detail = Institute & { support: { reason: string; createdAt: string; expiresAt: string; endedAt: string | null }[] };

/**
 * R-02 Institute licence: Campus on or off, end date, how many students and buses, add-ons, support access.
 * Pausing or revoking the licence closes Campus for the institute at once.
 */
export default function PlatformInstitutePage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Detail>();
  const load = useCallback(() => api<Detail>("GET", `/admin/platform/campus/institutes/${id}`).then(setD), [id]);
  const { busy, msg, setMsg, run } = useRunner(load);
  useEffect(() => {
    load().catch(() => setMsg({ tone: "error", text: "Could not load this institute." }));
  }, [load, setMsg]);

  if (!d) return msg ? <Notice tone="error">{msg.text}</Notice> : <Skeleton className="h-96 max-w-4xl" />;
  const l = d.license;
  const addOns: CampusAddOn[] = l.state === "NONE" ? [] : l.addOns;

  return (
    <section className="flex max-w-4xl flex-col gap-6">
      <Link href="/platform/campus" className="text-sm font-bold text-muted hover:text-ink">← Campus institutes</Link>
      <PageHeader title={d.name} sub={`${ORG_KIND_LABELS[d.kind]} · ${d.contact.name ?? ""}${d.contact.email ? ` (${d.contact.email})` : ""} · ${d.goLiveAt ? `live since ${dayLabel(d.goLiveAt)}` : "setting up, not live yet"}`} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">RYDO Campus licence</h2>
          <Badge tone={stateTone(l.state, l.state === "NONE" ? null : l.daysLeft)} dot>{STATE_LABEL[l.state]}</Badge>
        </div>
        {l.state !== "NONE" && (
          <p className="text-sm text-muted">
            {dayLabel(l.expiresAt)}{leftLabel(l) ? ` · ${leftLabel(l)}` : ""} · students {l.seatLimit ?? "no limit"} · buses {l.vehicleLimit ?? "no limit"}
            {l.statusReason && (l.state === "SUSPENDED" || l.state === "REVOKED") ? ` · reason: ${l.statusReason}` : ""}
          </p>
        )}
        <p className="text-xs text-muted">Pausing or revoking hides Campus for this institute at once. Renew to change the end date or the student and bus limits.</p>
        <LicenseControls
          key={`${l.state}-${l.state === "NONE" ? "" : `${l.expiresAt}-${l.seatLimit}-${l.vehicleLimit}`}`}
          orgId={d.id}
          product="CAMPUS"
          state={l.state}
          endsOn={l.state === "NONE" ? null : l.expiresAt}
          limits={l.state === "NONE" ? undefined : { seatLimit: l.seatLimit, vehicleLimit: l.vehicleLimit }}
          onChanged={() => void load()}
        />
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-lg font-extrabold">Add-ons</h2>
        {l.state === "NONE" ? (
          <p className="text-sm text-muted">Issue the Campus licence first.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            {CAMPUS_ADD_ONS.map((a) => {
              const on = addOns.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  aria-pressed={on}
                  disabled={busy}
                  onClick={() => run(() => api("PUT", `/admin/platform/campus/institutes/${d.id}/add-ons`, { addOns: on ? addOns.filter((x) => x !== a) : [...addOns, a] }), `${CAMPUS_ADD_ON_INFO[a].label} ${on ? "switched off" : "switched on"}.`)}
                  className={`flex flex-col gap-1 rounded-[18px] border p-4 text-left transition-colors ${on ? "border-ink bg-lime/30" : "border-line bg-white hover:border-ink"}`}
                >
                  <span className="flex items-center justify-between gap-2 font-extrabold">{CAMPUS_ADD_ON_INFO[a].label}<Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge></span>
                  <span className="text-xs text-muted">{CAMPUS_ADD_ON_INFO[a].hint}</span>
                </button>
              );
            })}
          </div>
        )}
        <p className="text-xs text-muted">Prices are not decided yet. The add-on screens come in a later phase; switching one on now only records it on the licence.</p>
      </Card>

      <div className="grid gap-4 sm:grid-cols-4">
        <StatTile label="Students" value={d.counts.students} hint={l.state !== "NONE" && l.seatLimit !== null ? `of ${l.seatLimit}` : undefined} />
        <StatTile label="Buses" value={d.counts.buses} hint={l.state !== "NONE" && l.vehicleLimit !== null ? `of ${l.vehicleLimit}` : undefined} />
        <StatTile label="Routes" value={d.counts.routes} />
        <StatTile label="Parents" value={d.counts.parents} />
      </div>

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">Support access</h2>
          <Link href={`/platform/clients/${d.id}`} className="text-sm font-extrabold underline">Open the client page to start a read-only support view</Link>
        </div>
        <p className="text-xs text-muted">Every support view has a reason, ends on its own and shows in the institute&apos;s activity log.</p>
        {d.support.length === 0 ? (
          <p className="text-sm text-muted">No support views yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {d.support.map((s, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="font-semibold">{s.reason}</span>
                <span className="text-muted">{dayLabel(s.createdAt)} · {s.endedAt ? "ended" : `until ${new Date(s.expiresAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

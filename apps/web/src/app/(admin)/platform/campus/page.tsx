"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CAMPUS_ADD_ON_INFO, ORG_KIND_LABELS } from "@rydo/shared";
import { api } from "@/lib/api";
import { STATE_LABEL, dayLabel, leftLabel, stateTone } from "@/lib/licenses";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { StatTile, type Institute } from "@/components/campus-bits";

/** R-01 Institutes: every RYDO Campus customer. Counts only, never student data. */
export default function PlatformCampusPage() {
  const [rows, setRows] = useState<Institute[]>();
  const [error, setError] = useState<string>();
  const load = useCallback(() => api<Institute[]>("GET", "/admin/platform/campus/institutes").then(setRows, () => setError("Could not load the institutes.")), []);
  useEffect(() => {
    void load();
  }, [load]);

  const active = rows?.filter((r) => r.license.state === "ACTIVE").length ?? 0;
  const students = rows?.reduce((n, r) => n + r.counts.students, 0) ?? 0;
  const buses = rows?.reduce((n, r) => n + r.counts.buses, 0) ?? 0;

  return (
    <section className="flex max-w-6xl flex-col gap-6">
      <PageHeader
        title="Campus institutes"
        sub="Schools and colleges on RYDO Campus. You see counts only, never a student's or parent's details."
        action={
          <Link href="/platform/clients/new?kind=SCHOOL" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-lime px-5 text-sm font-extrabold text-ink">
            <Icon name="plus" size={18} />
            Add an institute
          </Link>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {!rows ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Institutes" value={rows.length} />
            <StatTile label="Active Campus licences" value={active} />
            <StatTile label="Students on the bus" value={students} />
            <StatTile label="Buses" value={buses} />
          </div>
          {rows.length === 0 ? (
            <Card><p className="text-sm text-muted">No schools or colleges yet. Use Add an institute to create the first one.</p></Card>
          ) : (
            <Card className="p-0">
              <ul className="flex flex-col divide-y divide-line">
                {rows.map((r) => {
                  const l = r.license;
                  return (
                    <li key={r.id}>
                      <Link href={`/platform/campus/${r.id}`} className="grid gap-2 px-5 py-4 hover:bg-surface-2 md:grid-cols-[1.4fr_1fr_1.2fr_auto] md:items-center">
                        <span className="flex flex-col">
                          <span className="font-extrabold">{r.name}</span>
                          <span className="text-xs text-muted">{ORG_KIND_LABELS[r.kind]} · {r.contact.email ?? r.slug}{r.goLiveAt ? " · live" : " · setting up"}</span>
                        </span>
                        <span className="flex flex-col gap-1">
                          <Badge tone={stateTone(l.state, l.state === "NONE" ? null : l.daysLeft)}>{STATE_LABEL[l.state]}</Badge>
                          {l.state !== "NONE" && <span className="text-xs text-muted">{dayLabel(l.expiresAt)}{leftLabel(l) ? ` · ${leftLabel(l)}` : ""}</span>}
                        </span>
                        <span className="text-sm text-muted">
                          <b className="text-ink">{r.counts.students}</b>
                          {l.state !== "NONE" && l.seatLimit !== null ? `/${l.seatLimit}` : ""} students · <b className="text-ink">{r.counts.buses}</b>
                          {l.state !== "NONE" && l.vehicleLimit !== null ? `/${l.vehicleLimit}` : ""} buses · {r.counts.routes} routes · {r.counts.parents} parents
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {l.state !== "NONE" && l.addOns.map((a) => <Badge key={a} tone="lime">{CAMPUS_ADD_ON_INFO[a].label}</Badge>)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </>
      )}
    </section>
  );
}

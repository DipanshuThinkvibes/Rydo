"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, apiWithMeta } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Avatar, Badge, Button, EmptyState, Notice, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { CampusGate, CampusHero, PillTabs, Tile, useCampusRoles, useRunner } from "@/components/campus-bits";

interface ParentLink {
  id: string;
  name: string;
  relation: string;
  email: string;
  phone: string | null;
  isPrimary: boolean;
  status: "INVITED" | "PENDING" | "APPROVED" | "REMOVED";
  invitedAt: string;
  joined: boolean;
  student: { id: string; name: string; className: string; section: string | null; transport: string };
}
type Filter = "ALL" | "NOT_JOINED" | "PENDING" | "APPROVED";
type Meta = { notJoined: number; studentsWithoutParent: number };

/** W-09 Parent access: invite, approve, remove; see who has not joined. Only the institute links a parent to a child. */
export default function CampusParentsPage() {
  const { org } = useSession();
  const { students: canEdit } = useCampusRoles();
  const [rows, setRows] = useState<ParentLink[]>();
  const [meta, setMeta] = useState<Meta>();
  const [filter, setFilter] = useState<Filter>("ALL");
  const load = useCallback(
    () =>
      apiWithMeta<ParentLink[], Meta>("GET", "/admin/campus/parents").then((r) => {
        setRows(r.data);
        setMeta(r.meta);
      }),
    [],
  );
  const { busy, msg, setMsg, run } = useRunner(load);
  useEffect(() => {
    if (org) load().catch(() => setMsg({ tone: "error", text: "Could not load parent access." }));
  }, [org, load, setMsg]);

  const all = rows ?? [];
  const shown = all.filter((r) => (filter === "ALL" ? true : filter === "NOT_JOINED" ? !r.joined : r.status === filter));
  const approved = all.filter((r) => r.status === "APPROVED").length;
  const waiting = all.filter((r) => r.status === "PENDING").length;

  return (
    <CampusGate>
      <section className="flex max-w-6xl flex-col gap-6">
        <CampusHero title="Parent access" />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Tile icon="user" label="Parents invited" loading={!rows} value={all.length} />
          <Tile icon="check" label="Joined the app" loading={!rows} value={all.length - (meta?.notJoined ?? 0)} sub={meta ? `${meta.notJoined} not joined yet` : undefined} tone="lime" delay={50} />
          <Tile icon="clock" label="Waiting for approval" loading={!rows} value={waiting} tone={waiting ? "amber" : "white"} delay={100} />
          <Tile icon="alert" label="Students with no parent" loading={!meta} value={meta?.studentsWithoutParent ?? ""} tone={meta?.studentsWithoutParent ? "red" : "white"} href="/campus/students" delay={150} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <PillTabs
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "ALL", label: "All", count: all.length },
              { value: "NOT_JOINED", label: "Not joined", count: meta?.notJoined },
              { value: "PENDING", label: "Waiting", count: waiting },
              { value: "APPROVED", label: "Approved", count: approved },
            ]}
          />
          <span className="text-xs font-semibold text-muted">Removing access works at once and signs the parent out everywhere.</span>
        </div>

        {!rows ? (
          <Skeleton className="h-72" />
        ) : shown.length === 0 ? (
          <EmptyState icon="user" title="Nobody here">
            {all.length ? "Try another filter." : <>Invite parents from the <Link className="font-bold underline" href="/campus/students">Students</Link> page.</>}
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((g, i) => (
              <li key={g.id} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }} className="flex animate-rise flex-wrap items-center gap-4 rounded-[20px] bg-white p-4 shadow-soft ring-1 ring-line/70">
                <Avatar name={g.name} tone={g.joined ? "lime" : "sky"} size={46} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-extrabold">{g.name} <span className="font-semibold text-muted">· {g.relation} of {g.student.name}, Class {g.student.className}{g.student.section ? `-${g.student.section}` : ""}</span></span>
                  <span className="text-xs text-muted">{g.email}{g.phone ? ` · ${g.phone}` : ""} · invited {new Date(g.invitedAt).toLocaleDateString("en-IN")}</span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {g.isPrimary && <Badge tone="lime">Primary</Badge>}
                  <Badge tone={g.joined ? "success" : "neutral"}>{g.joined ? "Joined" : "Not joined"}</Badge>
                  <Badge tone={g.status === "APPROVED" ? "success" : g.status === "PENDING" ? "warning" : "info"}>{g.status === "INVITED" ? "Invite sent" : g.status === "PENDING" ? "Waiting" : "Approved"}</Badge>
                </span>
                {canEdit && (
                  <span className="flex gap-1.5">
                    {g.status !== "APPROVED" && <Button className="h-9" disabled={busy} onClick={() => run(() => api("POST", `/admin/campus/guardians/${g.id}/approve`), `${g.name} approved.`)}><Icon name="check" size={15} />Approve</Button>}
                    {!g.joined && <Button variant="soft" className="h-9" disabled={busy} onClick={() => run(() => api("POST", `/admin/campus/guardians/${g.id}/resend`), `Invite sent again to ${g.email}.`)}><Icon name="mail" size={15} />Resend</Button>}
                    <Button variant="soft" className="h-9" disabled={busy} onClick={() => confirm(`Remove ${g.name}'s access to ${g.student.name}? It ends at once.`) && run(() => api("POST", `/admin/campus/guardians/${g.id}/remove`), "Access removed.")}><Icon name="ban" size={15} />Remove</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </CampusGate>
  );
}

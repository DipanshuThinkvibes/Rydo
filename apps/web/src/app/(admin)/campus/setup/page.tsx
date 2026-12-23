"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Button, Notice, Ring, Skeleton } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { CampusGate, CampusHero, useCampusRoles, useRunner } from "@/components/campus-bits";

interface Setup {
  institute: string;
  steps: { key: string; title: string; done: boolean; detail: string; href: string }[];
  readyToGoLive: boolean;
  goLiveAt: string | null;
}
const STEP_ICON: Record<string, IconName> = { rules: "calendar", buses: "car", staff: "users", routes: "route", crew: "shield", students: "user", parents: "mail" };

/** W-01 Go-live setup: a checklist worked out from the data; each step opens the screen that completes it. */
export default function CampusSetupPage() {
  const { org } = useSession();
  const { transport } = useCampusRoles();
  const [s, setS] = useState<Setup>();
  const load = useCallback(() => api<Setup>("GET", "/admin/campus/setup").then(setS), []);
  const { busy, msg, setMsg, run } = useRunner(load);
  useEffect(() => {
    if (org) load().catch(() => setMsg({ tone: "error", text: "Could not load the setup checklist." }));
  }, [org, load, setMsg]);

  const done = s?.steps.filter((x) => x.done).length ?? 0;
  const total = s?.steps.length ?? 7;
  const next = s?.steps.find((x) => !x.done);

  return (
    <CampusGate>
      <section className="flex max-w-5xl flex-col gap-6">
        <CampusHero title="Go-live setup" />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
        {!s ? (
          <Skeleton className="h-96" />
        ) : (
          <>
            <div className="relative flex flex-wrap items-center gap-6 overflow-hidden rounded-[28px] bg-white p-6 shadow-soft ring-1 ring-line/70">
              <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-lime/40 blur-3xl" />
              <Ring value={s.goLiveAt ? 1 : done / total} size={112} stroke={10} tone="lime">
                <span className="flex flex-col items-center">
                  <span className="text-2xl font-extrabold">{s.goLiveAt ? "Live" : `${Math.round((done / total) * 100)}%`}</span>
                  {!s.goLiveAt && <span className="text-xs font-bold text-muted">{done} of {total}</span>}
                </span>
              </Ring>
              <div className="relative flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-sm font-bold text-muted">{s.institute}</span>
                <span className="text-2xl font-extrabold">{s.goLiveAt ? "Parents can follow the buses" : s.readyToGoLive ? "Everything is ready" : next ? `Next: ${next.title.toLowerCase()}` : "Almost there"}</span>
                <span className="text-sm text-muted">{s.goLiveAt ? `Live since ${new Date(s.goLiveAt).toLocaleDateString("en-IN")}.` : "Parents see nothing until you go live. Each step ticks itself when the data is in place."}</span>
              </div>
              {s.goLiveAt ? (
                <Badge tone="success" dot>Live for parents</Badge>
              ) : transport ? (
                <Button variant="lime" className="relative h-12 px-6" disabled={!s.readyToGoLive} loading={busy} onClick={() => confirm("Go live? Parents will see the buses and get alerts from now on.") && run(() => api("POST", "/admin/campus/go-live"), "You are live. Parents can now follow the buses.")}>
                  <Icon name="sparkle" size={18} />
                  Go live
                </Button>
              ) : null}
            </div>

            <ol className="grid gap-3 md:grid-cols-2">
              {s.steps.map((step, i) => (
                <li key={step.key} style={{ animationDelay: `${i * 40}ms` }} className="animate-rise">
                  <Link href={step.href} className={`group flex h-full items-center gap-4 rounded-[22px] p-4 shadow-soft transition-all hover:-translate-y-0.5 ${step.done ? "bg-white ring-1 ring-line/70" : step === next ? "bg-ink text-white" : "bg-white ring-1 ring-line/70"}`}>
                    <span className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${step.done ? "bg-lime text-ink" : step === next ? "bg-white/10 text-lime" : "bg-surface-2 text-muted"}`}>
                      <Icon name={step.done ? "check" : STEP_ICON[step.key] ?? "clipboard"} size={20} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={`text-xs font-extrabold uppercase tracking-[1.2px] ${step === next ? "text-lime" : "text-muted"}`}>Step {i + 1}{step.done ? " · done" : step === next ? " · next" : ""}</span>
                      <span className="font-extrabold">{step.title}</span>
                      <span className={`text-sm ${step === next ? "text-[#B8C2D6]" : "text-muted"}`}>{step.detail}</span>
                    </span>
                    <Icon name="arrowRight" size={18} className="shrink-0 opacity-50 transition-transform group-hover:translate-x-1 group-hover:opacity-100" />
                  </Link>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </CampusGate>
  );
}

"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { COMPANY_ISSUE_LABEL, COMPANY_ISSUE_PRIORITIES, COMPANY_ISSUE_PRIORITY_INFO, COMPANY_ISSUE_TYPES, type CompanyIssuePriority, type CompanyIssueStatus, type CompanyIssueType } from "@rydo/shared";
import { api, apiWithMeta, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import type { Client } from "@/lib/platform-types";
import { Badge, Button, EmptyState, Notice, PageHeader, Skeleton, Textarea, fieldClass, type BadgeTone } from "@/components/ui";
import { Icon } from "@/components/icons";

interface CompanyIssue {
  id: string;
  type: CompanyIssueType;
  description: string;
  status: CompanyIssueStatus;
  priority: CompanyIssuePriority;
  /** When RYDO must have answered, the first answer, and whether that time passed without one. */
  answerDue: string;
  firstAnswerAt: string | null;
  late: boolean;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
  raisedBy: { name: string | null; email: string } | null;
  owner: { name: string | null; email: string } | null;
  organization: { id: string; name: string };
}
interface Reply {
  id: string;
  body: string;
  fromRydo: boolean;
  createdAt: string;
  author: { name: string | null; email: string } | null;
}

const PRIORITY_TONE: Record<CompanyIssuePriority, BadgeTone> = { HIGH: "danger", NORMAL: "info", LOW: "neutral" };

/** 95 min → "1 h 35 min"; 50 h → "2 days". */
function span(ms: number) {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
  const d = Math.round(h / 24);
  return `${d} ${d === 1 ? "day" : "days"}`;
}

/** "Answer in 3 h", "Answered", or "Late by 2 h". */
function AnswerClock({ r, now }: { r: CompanyIssue; now: number }) {
  if (r.status === "RESOLVED") return null;
  if (r.firstAnswerAt) return <span className="inline-flex items-center gap-1 text-sm font-bold text-success"><Icon name="check" size={14} /> Answered</span>;
  const ms = new Date(r.answerDue).getTime() - now;
  return r.late ? <span className="inline-flex items-center gap-1 text-sm font-extrabold text-danger"><Icon name="clock" size={14} /> Late by {span(-ms)}</span> : <span className="inline-flex items-center gap-1 text-sm font-bold text-muted"><Icon name="clock" size={14} /> Answer in {span(ms)}</span>;
}

const STATUS_LABEL: Record<CompanyIssueStatus, string> = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved" };
const STATUS_TONE: Record<CompanyIssueStatus, BadgeTone> = { OPEN: "warning", IN_PROGRESS: "violet", RESOLVED: "success" };

export default function CompanyIssuesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <CompanyIssues />
    </Suspense>
  );
}

/** Issues org admins raise about their company's account. Ride and safety issues stay with each company. */
function CompanyIssues() {
  const { me } = useSession();
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [type, setType] = useState("");
  const [priority, setPriority] = useState("");
  const [late, setLate] = useState(params.get("late") ?? "");
  const [org, setOrg] = useState(params.get("org") ?? "");
  const [clients, setClients] = useState<Client[]>([]);
  const [rows, setRows] = useState<CompanyIssue[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ open: number; late: number }>();
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string>();

  const load = useCallback(() => {
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (type) q.set("type", type);
    if (org) q.set("orgId", org);
    if (priority) q.set("priority", priority);
    if (late) q.set("late", "true");
    return apiWithMeta<CompanyIssue[], { open: number; late: number }>("GET", `/admin/platform/company-issues?${q}`).then(
      (r) => {
        setRows(r.data);
        setCounts(r.meta);
        setNow(Date.now());
      },
      (e) => setError(e instanceof Error ? e.message : "Could not load."),
    );
  }, [status, type, org, priority, late]);

  useEffect(() => {
    if (!me?.user.isPlatformAdmin) return;
    api<Client[]>("GET", "/admin/platform/organizations").then(setClients, () => undefined);
  }, [me]);
  useEffect(() => {
    if (me?.user.isPlatformAdmin) void load();
  }, [me, load]);

  if (!me?.user.isPlatformAdmin) return <Notice tone="error">RYDO owner team only.</Notice>;

  const pick = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => {
    setRows(null);
    set(e.target.value);
  };

  return (
    <section className="flex w-full flex-col gap-5">
      <PageHeader title="Company Issues" sub="Raised by org admins about their company's account: licence, employee limit, sign-in, company details. Ride and safety issues stay with each company." />
      {error && <Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice>}
      {counts && counts.open > 0 && (
        <Notice tone="error">
          {counts.open} {counts.open === 1 ? "issue is" : "issues are"} not resolved yet{counts.late > 0 ? `; ${counts.late} waited longer than the answer time` : ""}. Answer times: {COMPANY_ISSUE_PRIORITIES.map((p) => `${COMPANY_ISSUE_PRIORITY_INFO[p].label} ${COMPANY_ISSUE_PRIORITY_INFO[p].answerHours} h`).join(", ")}.
        </Notice>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[200px] flex-1 flex-col gap-1.5 text-sm font-bold">
          Client
          <select className={`${fieldClass} px-3`} value={org} onChange={pick(setOrg)}>
            <option value="">All clients</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="flex min-w-[170px] flex-col gap-1.5 text-sm font-bold">
          Type
          <select className={`${fieldClass} px-3`} value={type} onChange={pick(setType)}>
            <option value="">All types</option>
            {COMPANY_ISSUE_TYPES.map((t) => <option key={t} value={t}>{COMPANY_ISSUE_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="flex min-w-[170px] flex-col gap-1.5 text-sm font-bold">
          Status
          <select className={`${fieldClass} px-3`} value={status} onChange={pick(setStatus)}>
            <option value="">All</option>
            <option value="OPEN">Open</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </label>
        <label className="flex min-w-[150px] flex-col gap-1.5 text-sm font-bold">
          Priority
          <select className={`${fieldClass} px-3`} value={priority} onChange={pick(setPriority)}>
            <option value="">All</option>
            {COMPANY_ISSUE_PRIORITIES.map((p) => <option key={p} value={p}>{COMPANY_ISSUE_PRIORITY_INFO[p].label}</option>)}
          </select>
        </label>
        <label className="flex min-w-[170px] flex-col gap-1.5 text-sm font-bold">
          Answer time
          <select className={`${fieldClass} px-3`} value={late} onChange={pick(setLate)}>
            <option value="">Any</option>
            <option value="true">Late, not answered</option>
          </select>
        </label>
      </div>

      {rows === null && [0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}
      {rows && rows.length === 0 && <EmptyState icon="flag" title="No Company Issues Here">When an org admin asks RYDO for help with their account, it shows up here.</EmptyState>}
      {rows && rows.length > 0 && (() => {
        // The request on the right: the one picked, else the first in the list.
        const current = rows.find((r) => r.id === open) ?? rows[0];
        return (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
            <ul aria-label="Requests" className="flex flex-col gap-2 lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-108px)] lg:overflow-y-auto lg:pr-1">
              {rows.map((r) => {
                const on = r.id === current.id;
                return (
                  <li key={r.id}>
                    <button type="button" onClick={() => setOpen(r.id)} aria-current={on ? "true" : undefined} className={`flex w-full flex-col gap-2 rounded-[20px] border-2 p-4 text-left shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-lift ${on ? "border-ink bg-white" : "border-transparent bg-white"}`}>
                      <span className="flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${r.status === "RESOLVED" ? "bg-success" : r.late && !r.firstAnswerAt ? "bg-danger" : "bg-warning"}`} aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-base font-extrabold">{r.organization.name}</span>
                        <span className="shrink-0 text-sm text-muted">{fmtWhen(r.createdAt)}</span>
                      </span>
                      <span className="text-sm font-extrabold text-ink/80">{COMPANY_ISSUE_LABEL[r.type]}</span>
                      <span className="line-clamp-2 text-sm text-muted">{r.description}</span>
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={PRIORITY_TONE[r.priority]}>{COMPANY_ISSUE_PRIORITY_INFO[r.priority].label}</Badge>
                        <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                        <span className="ml-auto"><AnswerClock r={r} now={now} /></span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <IssueWork key={current.id + current.status + current.priority + (current.firstAnswerAt ?? "")} issue={current} now={now} meId={me.user.email} onChanged={load} />
          </div>
        );
      })()}
    </section>
  );
}

/** One label and value in the request details. */
function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-surface px-4 py-3">
      <dt className="text-sm font-bold text-muted">{k}</dt>
      <dd className="break-words text-base font-extrabold">{children}</dd>
    </div>
  );
}

/** Take the issue, move it along, and say how it was solved. Resolving emails the org admin who raised it. */
function IssueWork({ issue: r, now, meId, onChanged }: { issue: CompanyIssue; now: number; meId?: string; onChanged: () => Promise<unknown> }) {
  const [status, setStatus] = useState<CompanyIssueStatus>(r.status);
  const [prio, setPrio] = useState<CompanyIssuePriority>(r.priority);
  const [note, setNote] = useState(r.resolution ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [replies, setReplies] = useState<Reply[] | null>(null);
  const [answer, setAnswer] = useState("");
  const mine = !!r.owner && r.owner.email === meId;
  useEffect(() => {
    api<{ replies: Reply[] }>("GET", `/admin/platform/company-issues/${r.id}`).then((t) => setReplies(t.replies), () => setReplies([]));
  }, [r.id]);

  async function send(key: string, body: object) {
    setBusy(key);
    setError(undefined);
    try {
      if (key === "reply") {
        await api("POST", `/admin/platform/company-issues/${r.id}/replies`, body);
        setAnswer("");
      } else await api("PATCH", `/admin/platform/company-issues/${r.id}`, body);
      await onChanged();
    } catch (e) {
      setError(e instanceof RequestError ? (e.fields ? Object.values(e.fields)[0] : e.message) : "That didn't work.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <article aria-label={`Request from ${r.organization.name}`} className="flex min-w-0 animate-rise flex-col overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-line">
      {/* Header: who asked, about what, and where it stands */}
      <header className="relative overflow-hidden bg-ink px-6 py-5 text-white">
        <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-lime/20 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-extrabold uppercase tracking-[2px] text-lime">{COMPANY_ISSUE_LABEL[r.type]}</p>
            <h2 className="mt-1 text-2xl font-extrabold">{r.organization.name}</h2>
            <p className="mt-1 text-sm text-[#B8C2D6]">Raised {fmtWhen(r.createdAt)} by {r.raisedBy?.name ?? "an org admin"}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={PRIORITY_TONE[r.priority]}>{COMPANY_ISSUE_PRIORITY_INFO[r.priority].label} priority</Badge>
            <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
          </div>
        </div>
      </header>

      <div className="flex flex-col gap-6 p-6">
        {/* The request itself */}
        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-base font-extrabold"><Icon name="flag" size={16} /> Request</h3>
          <p className="whitespace-pre-wrap break-words rounded-2xl border-l-4 border-ink bg-surface px-5 py-4 text-base leading-relaxed">{r.description}</p>
        </section>

        <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <Fact k="Raised by">{r.raisedBy?.name ?? "An org admin"}{r.raisedBy && <span className="block text-sm font-semibold text-muted">{r.raisedBy.email}</span>}</Fact>
          <Fact k="Owner at RYDO">{r.owner?.name ?? "Not assigned"}</Fact>
          <Fact k="Answer">{r.status === "RESOLVED" ? "Resolved" : <AnswerClock r={r} now={now} />}<span className="block text-sm font-semibold text-muted">due {fmtWhen(r.answerDue)}</span></Fact>
          {r.firstAnswerAt && <Fact k="First answer">{fmtWhen(r.firstAnswerAt)}</Fact>}
          {r.resolvedAt && <Fact k="Resolved">{fmtWhen(r.resolvedAt)}</Fact>}
        </dl>

        {/* Messages between RYDO and the org admin */}
        <section className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 text-base font-extrabold"><Icon name="chat" size={16} /> Messages{replies && replies.length > 0 ? ` (${replies.length})` : ""}</h3>
          <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
            {replies === null && <Skeleton className="h-12" />}
            {replies?.length === 0 && <p className="text-base text-muted">No messages yet. Your first reply stops the answer clock.</p>}
            {replies?.map((m) => (
              <div key={m.id} className={`flex max-w-[85%] flex-col gap-1 ${m.fromRydo ? "self-end items-end" : "self-start"}`}>
                <span className="text-sm font-bold text-muted">{m.fromRydo ? "RYDO" : r.organization.name} · {m.author?.name ?? "someone"}</span>
                <p className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-base ${m.fromRydo ? "rounded-br-md bg-ink text-white" : "rounded-bl-md bg-white ring-1 ring-line"}`}>{m.body}</p>
                <span className="text-xs font-semibold text-muted">{fmtWhen(m.createdAt)}</span>
              </div>
            ))}
          </div>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send("reply", { body: answer.trim() });
            }}
          >
            <Textarea id={`reply-${r.id}`} label="Reply to the org admin (they get it by email)" value={answer} onChange={(e) => setAnswer(e.target.value)} rows={3} maxLength={2000} />
            <Button type="submit" variant="lime" className="self-start" loading={busy === "reply"} disabled={answer.trim().length < 2}><Icon name="mail" size={16} /> Send reply</Button>
          </form>
        </section>

        {/* Handle the request */}
        <section className="flex flex-col gap-3 border-t border-line pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-extrabold"><Icon name="settings" size={16} /> Handle This Request</h3>
            {!mine && r.status !== "RESOLVED" && (
              <Button variant="ghost" loading={busy === "take"} onClick={() => send("take", { takeIt: true })}>
                <Icon name="user" size={16} /> Take it
              </Button>
            )}
          </div>
      <form
        className="flex flex-col gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void send("save", { status, resolution: note.trim(), ...(prio !== r.priority ? { priority: prio } : {}) });
        }}
      >
        <div className="flex flex-wrap gap-3">
        <label className="flex min-w-[150px] flex-col gap-1.5 font-bold">
          Priority
          <select className={`${fieldClass} px-3`} value={prio} onChange={(e) => setPrio(e.target.value as CompanyIssuePriority)}>
            {COMPANY_ISSUE_PRIORITIES.map((p) => <option key={p} value={p}>{COMPANY_ISSUE_PRIORITY_INFO[p].label} (answer in {COMPANY_ISSUE_PRIORITY_INFO[p].answerHours} h)</option>)}
          </select>
        </label>
        <label className="flex min-w-[170px] flex-col gap-1.5 font-bold">
          Status
          <select className={`${fieldClass} px-3`} value={status} onChange={(e) => setStatus(e.target.value as CompanyIssueStatus)}>
            <option value="OPEN">Open</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </label>
        </div>
        <Textarea id={`res-${r.id}`} label={status === "RESOLVED" ? "How was it solved? (the org admin gets this by email)" : "Notes"} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={busy === "save"} disabled={status === "RESOLVED" && note.trim().length < 3}>Save</Button>
          <Link href={`/platform/clients/${r.organization.id}`} className="font-extrabold underline">Open {r.organization.name}</Link>
        </div>
      </form>
        </section>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </article>
  );
}

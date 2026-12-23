"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { COMPANY_ISSUE_LABEL, COMPANY_ISSUE_PRIORITIES, COMPANY_ISSUE_PRIORITY_INFO, COMPANY_ISSUE_TYPES, type CompanyIssuePriority, type CompanyIssueStatus, type CompanyIssueType } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Notice, PageHeader, Skeleton, Textarea, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Issue {
  id: string;
  type: CompanyIssueType;
  description: string;
  status: CompanyIssueStatus;
  priority: CompanyIssuePriority;
  answerDue: string;
  firstAnswerAt: string | null;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
  raisedBy: { name: string | null; email: string } | null;
}
interface Reply {
  id: string;
  body: string;
  fromRydo: boolean;
  createdAt: string;
  author: { name: string | null; email: string } | null;
}

const STATUS_LABEL: Record<CompanyIssueStatus, string> = { OPEN: "Waiting for RYDO", IN_PROGRESS: "RYDO is on it", RESOLVED: "Solved" };
const STATUS_TONE: Record<CompanyIssueStatus, "warning" | "ink" | "success"> = { OPEN: "warning", IN_PROGRESS: "ink", RESOLVED: "success" };
/** What each kind of issue is for, shown under the type picker. */
const TYPE_HINT: Record<CompanyIssueType, string> = {
  LICENCE: "Renew, start or change a licence.",
  EMPLOYEE_LIMIT: "More seats on your plan.",
  SIGN_IN: "Someone at your company cannot sign in.",
  COMPANY_DETAILS: "Offices, email domains or legal details.",
  APP_PROBLEM: "Something in RYDO is not working.",
  OTHER: "Bills or anything else.",
};

export default function RydoSupportPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <RydoSupport />
    </Suspense>
  );
}

/** The Org admin asks RYDO for help with the company's account and follows the answer. Ride and safety issues stay in Employee issues. */
function RydoSupport() {
  const { org, can } = useSession();
  const params = useSearchParams();
  const asked = params.get("type") as CompanyIssueType | null;
  const [rows, setRows] = useState<Issue[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [type, setType] = useState<CompanyIssueType>(asked && COMPANY_ISSUE_TYPES.includes(asked) ? asked : "LICENCE");
  const [priority, setPriority] = useState<CompanyIssuePriority>("NORMAL");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();

  const admin = can("ORG_ADMIN");
  const load = useCallback(() => api<Issue[]>("GET", "/admin/company-issues").then(setRows, () => setMsg({ tone: "error", text: "Could not load your issues." })), [setRows, setMsg]);
  useEffect(() => {
    if (org && admin) void load();
  }, [org, admin, load]);

  if (!org) return <p className="text-muted">Choose a company first.</p>;
  if (!admin) return <Notice tone="error">Only your Org admin can contact RYDO support.</Notice>;

  async function raise(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setMsg(undefined);
    try {
      const row = await api<Issue>("POST", "/admin/company-issues", { type, priority, description: text.trim() });
      setText("");
      setMsg({ tone: "ok", text: `Sent to RYDO. They answer within ${COMPANY_ISSUE_PRIORITY_INFO[priority].answerHours} hours.` });
      await load();
      setOpen(row.id);
    } catch (err) {
      if (err instanceof RequestError) {
        setFields(err.fields ?? {});
        setMsg({ tone: "error", text: err.message });
      }
    } finally {
      setBusy(false);
    }
  }

  const waiting = rows?.filter((r) => r.status !== "RESOLVED").length ?? 0;

  return (
    <section className="flex w-full flex-col gap-5">
      <PageHeader title="RYDO Support" sub="Ask the RYDO team about your licence, seats, sign-in, company details or a bill. For an employee's ride or safety problem, use Employee issues." />
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      <Card title="Ask RYDO" sub={`Answer times: ${COMPANY_ISSUE_PRIORITIES.map((p) => `${COMPANY_ISSUE_PRIORITY_INFO[p].label.toLowerCase()} ${COMPANY_ISSUE_PRIORITY_INFO[p].answerHours} h`).join(", ")}. You get RYDO's replies by email too.`} icon="chat" tone="lime">
        <form onSubmit={raise} className="flex flex-col gap-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              About
              <select className={`${fieldClass} px-3`} value={type} onChange={(e) => setType(e.target.value as CompanyIssueType)}>
                {COMPANY_ISSUE_TYPES.map((t) => <option key={t} value={t}>{COMPANY_ISSUE_LABEL[t]}</option>)}
              </select>
              <span className="text-xs font-normal text-muted">{TYPE_HINT[type]}</span>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              How urgent
              <select className={`${fieldClass} px-3`} value={priority} onChange={(e) => setPriority(e.target.value as CompanyIssuePriority)}>
                {COMPANY_ISSUE_PRIORITIES.map((p) => <option key={p} value={p}>{COMPANY_ISSUE_PRIORITY_INFO[p].label} (answer in {COMPANY_ISSUE_PRIORITY_INFO[p].answerHours} h)</option>)}
              </select>
            </label>
          </div>
          <Textarea id="issue-text" label="What do you need?" hint="Add names, emails or bill numbers that help RYDO." rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} error={fields.description} />
          <Button type="submit" loading={busy} disabled={text.trim().length < 10} className="self-start"><Icon name="mail" size={15} /> Send to RYDO</Button>
        </form>
      </Card>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-extrabold">Your Requests</h2>
        {waiting > 0 && <span className="text-sm text-muted">{waiting} not solved yet</span>}
      </div>
      {rows === null && [0, 1].map((i) => <Skeleton key={i} className="h-16" />)}
      {rows?.length === 0 && <EmptyState icon="chat" title="Nothing Asked Yet">When you ask RYDO something, the conversation shows here.</EmptyState>}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-[22px] bg-white shadow-soft">
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left text-sm transition-colors hover:bg-surface">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2"><Icon name="chat" size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="font-extrabold">{COMPANY_ISSUE_LABEL[r.type]}</span>
                  <span className="text-muted"> · {fmtWhen(r.createdAt)}</span>
                  <span className="block truncate text-sm text-muted">{r.description}</span>
                </span>
                {r.status !== "RESOLVED" && <span className="text-sm font-bold text-muted">{r.firstAnswerAt ? "RYDO answered" : `Answer by ${fmtWhen(r.answerDue)}`}</span>}
                <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                <Icon name="arrowRight" size={14} className={`text-muted transition-transform ${open === r.id ? "rotate-90" : ""}`} />
              </button>
              {open === r.id && <Thread key={r.id + r.status} issue={r} onChanged={load} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The conversation with RYDO. Replying to a solved request opens it again. */
function Thread({ issue: r, onChanged }: { issue: Issue; onChanged: () => Promise<unknown> }) {
  const [replies, setReplies] = useState<Reply[] | null>(null);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    api<{ replies: Reply[] }>("GET", `/admin/company-issues/${r.id}`).then((t) => setReplies(t.replies), () => setReplies([]));
  }, [r.id]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const t = await api<{ replies: Reply[] }>("POST", `/admin/company-issues/${r.id}/replies`, { body: answer.trim() });
      setReplies(t.replies);
      setAnswer("");
      await onChanged();
    } catch (err) {
      setError(err instanceof RequestError ? (err.fields ? Object.values(err.fields)[0] : err.message) : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex animate-rise flex-col gap-3 bg-surface px-5 py-4 text-sm">
      <p className="whitespace-pre-wrap break-words">{r.description}</p>
      <p className="text-sm text-muted">
        Asked by {r.raisedBy?.name ?? "your Org admin"} · {COMPANY_ISSUE_PRIORITY_INFO[r.priority].label} priority
        {r.resolvedAt ? ` · solved ${fmtWhen(r.resolvedAt)}` : ""}
      </p>
      {r.resolution && r.status === "RESOLVED" && (
        <p className="rounded-2xl bg-success-bg p-3 text-success"><b>How RYDO solved it:</b> {r.resolution}</p>
      )}
      {replies === null && <Skeleton className="h-12" />}
      {replies?.length === 0 && <p className="text-sm text-muted">No replies yet. RYDO answers here and by email.</p>}
      {replies?.map((m) => (
        <div key={m.id} className={`max-w-[85%] rounded-2xl p-3 ${m.fromRydo ? "self-start bg-lime/30" : "self-end bg-white ring-1 ring-line"}`}>
          <p className="whitespace-pre-wrap break-words">{m.body}</p>
          <p className="mt-1 text-sm text-muted">{m.fromRydo ? "RYDO" : "You"} · {m.author?.name ?? "someone"} · {fmtWhen(m.createdAt)}</p>
        </div>
      ))}
      <form onSubmit={send} className="flex flex-col gap-2">
        <Textarea id={`reply-${r.id}`} label={r.status === "RESOLVED" ? "Not solved after all? Reply to open it again" : "Reply to RYDO"} rows={2} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <Button type="submit" variant="lime" className="h-9 self-start" loading={busy} disabled={answer.trim().length < 2}><Icon name="mail" size={15} /> Send reply</Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

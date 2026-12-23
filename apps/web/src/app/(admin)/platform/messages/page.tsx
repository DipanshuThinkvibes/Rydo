"use client";

import { useCallback, useEffect, useState } from "react";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import type { Client } from "@/lib/platform-types";
import { Badge, Button, Card, EmptyState, Input, Notice, PageHeader, Skeleton, Textarea, fieldClass } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Sent {
  id: string;
  subject: string;
  body: string;
  audience: "ALL" | "SELECTED";
  clients: string[];
  sentTo: number;
  sentBy: string | null;
  createdAt: string;
}

/** Email the org admins of every client, or of the clients picked: new features, maintenance, policy changes. */
export default function MessagesPage() {
  const { me } = useSession();
  const [clients, setClients] = useState<Client[]>([]);
  const [rows, setRows] = useState<Sent[] | null>(null);
  const [f, setF] = useState({ subject: "", body: "", audience: "ALL" as "ALL" | "SELECTED", ids: [] as string[] });
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => api<Sent[]>("GET", "/admin/platform/broadcasts").then(setRows, () => setRows([])), []);
  useEffect(() => {
    if (!me?.user.isPlatformAdmin) return;
    api<Client[]>("GET", "/admin/platform/organizations").then(setClients, () => undefined);
    void load();
  }, [me, load]);

  if (!me?.user.isPlatformAdmin) return <Notice tone="error">RYDO owner team only.</Notice>;
  const active = clients.filter((c) => c.status === "ACTIVE");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const who = f.audience === "ALL" ? `the org admins of all ${active.length} active clients` : `the org admins of ${f.ids.length} client${f.ids.length === 1 ? "" : "s"}`;
    if (!confirm(`Email "${f.subject}" to ${who}?`)) return;
    setBusy(true);
    setMsg(undefined);
    try {
      const r = await api<{ clients: number; sentTo: number }>("POST", "/admin/platform/broadcasts", { subject: f.subject.trim(), body: f.body.trim(), audience: f.audience, organizationIds: f.audience === "SELECTED" ? f.ids : [] });
      setMsg({ tone: "ok", text: `Sent to ${r.sentTo} org admin${r.sentTo === 1 ? "" : "s"} at ${r.clients} client${r.clients === 1 ? "" : "s"}.` });
      setF({ subject: "", body: "", audience: "ALL", ids: [] });
      await load();
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof RequestError ? (err.fields ? Object.values(err.fields)[0] : err.message) : "That didn't work." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex w-full flex-col gap-5">
      <PageHeader title="Client Announcements" sub="One email to the org admins at each client: new features, planned maintenance, policy changes." />
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}

      <Card title="New Announcement" sub="Each org admin gets it once, by email." icon="megaphone" tone="lime">
        <form className="flex flex-col gap-4" onSubmit={send}>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              Send to
              <select className={`${fieldClass} px-3`} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value as "ALL" | "SELECTED" })}>
                <option value="ALL">All active clients ({active.length})</option>
                <option value="SELECTED">Clients I pick</option>
              </select>
            </label>
            <div className="sm:col-span-2">
              <Input id="m-subject" label="Subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required minLength={3} maxLength={120} />
            </div>
          </div>
          {f.audience === "SELECTED" && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-bold">Clients ({f.ids.length} picked)</legend>
              <div className="flex max-h-48 flex-wrap gap-2 overflow-auto rounded-2xl bg-surface p-3">
                {clients.map((c) => {
                  const on = f.ids.includes(c.id);
                  return (
                    <button key={c.id} type="button" aria-pressed={on} onClick={() => setF({ ...f, ids: on ? f.ids.filter((x) => x !== c.id) : [...f.ids, c.id] })} className={`flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-bold transition-colors ${on ? "border-ink bg-white" : "border-line bg-surface hover:border-line-strong"}`}>
                      {on && <Icon name="check" size={13} />} {c.name}
                    </button>
                  );
                })}
                {clients.length === 0 && <span className="text-sm text-muted">No clients yet.</span>}
              </div>
            </fieldset>
          )}
          <Textarea id="m-body" label="Message" rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required minLength={10} maxLength={5000} hint="Plain text. We add “Hi <name>,” at the top and “— Team RYDO” at the end." />
          <Button type="submit" className="self-start" loading={busy} disabled={f.audience === "SELECTED" && f.ids.length === 0}><Icon name="mail" size={16} /> Send</Button>
        </form>
      </Card>

      <h2 className="text-lg font-extrabold">Sent</h2>
      {rows === null && [0, 1].map((i) => <Skeleton key={i} className="h-16" />)}
      {rows && rows.length === 0 && <EmptyState icon="megaphone" title="Nothing Sent Yet">Announcements you send show up here.</EmptyState>}
      {rows && rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-[22px] bg-white shadow-soft">
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left text-sm transition-colors hover:bg-surface">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2"><Icon name="megaphone" size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-extrabold">{r.subject}</span>
                  <span className="block truncate text-sm text-muted">{r.audience === "ALL" ? "All active clients" : r.clients.join(", ")} · {r.sentTo} people · {r.sentBy ?? "RYDO"}</span>
                </span>
                <span className="text-sm text-muted">{fmtWhen(r.createdAt)}</span>
                <Badge tone={r.audience === "ALL" ? "lime" : "neutral"}>{r.audience === "ALL" ? "Everyone" : "Picked"}</Badge>
              </button>
              {open === r.id && <p className="animate-rise whitespace-pre-wrap break-words bg-surface px-5 py-4 text-sm">{r.body}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

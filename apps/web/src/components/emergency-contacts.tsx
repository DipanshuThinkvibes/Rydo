"use client";

import { useCallback, useEffect, useState } from "react";
import { MAX_EMERGENCY_CONTACTS } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { Badge, Button, Input, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";

interface Contact { id: string; name: string; phone: string; email: string | null; relation: string | null }
type Msg = { tone: "ok" | "error"; text: string } | undefined;
const blank = { name: "", phone: "", email: "", relation: "" };

/** People to tell when you travel. Shown on Edit profile; during a live ride you can send them the trip link. */
export function EmergencyContacts() {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Contact[]>("GET", "/me/emergency-contacts").then(setContacts, () => setContacts([])), []);
  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setMsg(undefined);
    const body = { name: form.name, phone: form.phone, email: form.email || undefined, relation: form.relation || undefined };
    try {
      if (editing) await api("PATCH", `/me/emergency-contacts/${editing}`, body);
      else await api("POST", "/me/emergency-contacts", body);
      setForm(blank);
      setEditing(null);
      setOpen(false);
      setMsg({ tone: "ok", text: "Emergency contact saved." });
      await load();
    } catch (err) {
      if (err instanceof RequestError) {
        setFields(err.fields ?? {});
        setMsg({ tone: "error", text: err.message });
      }
    } finally {
      setBusy(false);
    }
  }

  const list = contacts ?? [];
  const showForm = open || editing;
  return (
    <section id="emergency" className="scroll-mt-28 overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-line">
      <div className="relative flex flex-wrap items-center gap-4 overflow-hidden bg-ink px-5 py-5 text-white sm:px-6">
        <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-lime/20 blur-3xl" />
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFEDD5] text-[#9A3412]"><Icon name="phone" size={20} /></span>
        <div className="relative min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold leading-tight">Emergency contacts <Badge tone="neutral">{list.length} of {MAX_EMERGENCY_CONTACTS}</Badge></h2>
          <p className="mt-0.5 text-sm text-[#B8C2D6]">We tell them if you press SOS, and you can send them a live link during a ride.</p>
        </div>
        {!showForm && list.length < MAX_EMERGENCY_CONTACTS && <Button variant="lime" className="relative h-10 shrink-0" onClick={() => setOpen(true)}><Icon name="plus" size={16} /> Add contact</Button>}
      </div>

      <div className="flex flex-col gap-3 p-5 sm:p-6">
        {contacts !== null && list.length === 0 && !showForm && (
          <p className="rounded-2xl border-[1.5px] border-dashed border-line-strong p-5 text-center text-sm text-muted">No contacts yet. Add someone who should know when you travel.</p>
        )}

        {list.length > 0 && (
          <ul className="grid gap-3 md:grid-cols-2">
            {list.map((c) => (
              <li key={c.id} className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FFEDD5] text-base font-extrabold text-[#9A3412]">{c.name[0]?.toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-extrabold">{c.name}</span>
                    {c.relation && <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-muted">{c.relation}</span>}
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-sm font-semibold"><Icon name="phone" size={13} className="shrink-0 text-muted" /> {c.phone}</span>
                  <span className={`flex items-center gap-1.5 text-sm ${c.email ? "text-muted" : "font-semibold text-warning"}`}>
                    <Icon name="mail" size={13} className="shrink-0" /> <span className="truncate">{c.email ?? "Add an email to send live trips"}</span>
                  </span>
                </span>
                <span className="flex shrink-0 flex-col gap-1">
                  <button type="button" aria-label={`Edit ${c.name}`} title="Edit" onClick={() => { setEditing(c.id); setForm({ name: c.name, phone: c.phone, email: c.email ?? "", relation: c.relation ?? "" }); }} className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-muted shadow-soft hover:text-ink"><Icon name="pencil" size={15} /></button>
                  <button type="button" aria-label={`Remove ${c.name}`} title="Remove" onClick={async () => { if (confirm(`Remove ${c.name}?`)) { await api("DELETE", `/me/emergency-contacts/${c.id}`); void load(); } }} className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-muted shadow-soft hover:text-danger"><Icon name="x" size={15} /></button>
                </span>
              </li>
            ))}
          </ul>
        )}

        {showForm && (
          <form onSubmit={save} className="grid animate-rise gap-4 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2">
            <p className="text-sm font-extrabold sm:col-span-2">{editing ? "Edit contact" : "New contact"}</p>
            <Input id="c-name" label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={fields.name} />
            <Input id="c-rel" label="Relation (optional)" placeholder="Mother, friend…" value={form.relation} onChange={(e) => setForm({ ...form, relation: e.target.value })} />
            <Input id="c-phone" label="Phone" required placeholder="+91 98765 43210" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} error={fields.phone} />
            <Input id="c-email" label="Email (to send live trips)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={fields.email} />
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => { setEditing(null); setOpen(false); setForm(blank); }}>Cancel</Button>
              <Button type="submit" loading={busy}>{editing ? "Save contact" : "Add contact"}</Button>
            </div>
          </form>
        )}

        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
      </div>
    </section>
  );
}

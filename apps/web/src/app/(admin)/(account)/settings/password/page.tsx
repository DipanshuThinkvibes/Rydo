"use client";

import { useState } from "react";
import { api, RequestError } from "@/lib/api";
import { Button, Input, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Section, type Msg } from "@/components/account-hub";

/** Change password, on its own page (the RYDO owner's My account → Change password). */
export default function ChangePasswordPage() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState(false);
  const strong = next.length >= 8 && /[A-Za-z]/.test(next) && /\d/.test(next);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setFields({});
    setMsg(undefined);
    if (next !== again) return setFields({ again: "The two new passwords are different." });
    setBusy(true);
    try {
      await api("POST", "/me/password", { currentPassword: current || undefined, newPassword: next });
      setCurrent("");
      setNext("");
      setAgain("");
      setMsg({ tone: "ok", text: "Password changed." });
    } catch (err) {
      if (err instanceof RequestError) {
        setFields(err.fields ?? {});
        setMsg({ tone: "error", text: err.message });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <Section icon="key" title="Change password" sub="Use at least 8 characters with a letter and a number.">
          <form onSubmit={save} className="flex flex-col gap-4">
            <Input id="pw-current" label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={fields.currentPassword} />
            <Input id="pw-new" label="New password" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} error={fields.newPassword} />
            <Input id="pw-again" label="New password again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} error={fields.again} />
            <p className="text-xs text-muted">Never set a password? Leave the current one empty.</p>
            {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
            <Button type="submit" loading={busy} disabled={!strong || !again} className="self-start">Change password</Button>
          </form>
        </Section>
      </div>
      <div className="lg:col-span-2">
        <Section icon="shield" title="A strong password">
          <ul className="flex flex-col gap-2 text-sm">
            {[
              ["At least 8 characters", next.length >= 8],
              ["Has a letter", /[A-Za-z]/.test(next)],
              ["Has a number", /\d/.test(next)],
              ["Both new passwords match", !!next && next === again],
            ].map(([t, ok]) => (
              <li key={t as string} className="flex items-center gap-2.5 rounded-2xl bg-surface p-3">
                <span className={`flex h-6 w-6 items-center justify-center rounded-full ${ok ? "bg-success-bg text-success" : "bg-white text-muted"}`}><Icon name={ok ? "check" : "minus"} size={12} /></span>
                <span className="font-bold">{t}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

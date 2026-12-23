"use client";

import { useEffect, useState } from "react";
import { RIDE_PREFERENCE_KEYS, RIDE_PREFERENCE_LABEL, type RidePreferences } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Button, Input, Notice, Select } from "@/components/ui";
import { Section, useAccount, type Msg } from "@/components/account-hub";
import { EmergencyContacts } from "@/components/emergency-contacts";
import { ProfileDetailsForm } from "@/components/profile-details";

/** Profile tab: who you are, how others see you, and what is left to complete. Fields adapt to your profile. */
export default function ProfilePage() {
  const { me, org, reload, isAdmin } = useSession();
  const { profile, emailState, setEmailState, reloadProfile, removePhoto } = useAccount();

  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [gender, setGender] = useState<string | null>(null);
  const [pMsg, setPMsg] = useState<Msg>();
  const [pFields, setPFields] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Comfort wishes for rides I take; drivers who meet them rank a little higher and say so.
  const [wishes, setWishes] = useState<RidePreferences | null>(null);
  useEffect(() => {
    if (org) api<RidePreferences>("GET", "/me/ride-preferences").then(setWishes, () => setWishes({}));
  }, [org]);
  async function toggleWish(k: (typeof RIDE_PREFERENCE_KEYS)[number]) {
    const next = !wishes?.[k];
    setWishes((w) => ({ ...(w ?? {}), [k]: next }));
    try {
      setWishes(await api<RidePreferences>("PATCH", "/me/ride-preferences", { [k]: next }));
    } catch {
      setWishes((w) => ({ ...(w ?? {}), [k]: !next }));
    }
  }

  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [eMsg, setEMsg] = useState<Msg>();
  const [eBusy, setEBusy] = useState(false);

  // The form starts from the saved profile and only keeps what the person has changed.
  const nameVal = name ?? profile?.name ?? me?.user.name ?? "";
  const phoneVal = phone ?? profile?.phone ?? "";
  const genderVal = gender ?? profile?.gender ?? "UNDISCLOSED";

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setPFields({});
    setPMsg(undefined);
    setSaving(true);
    try {
      await api("PATCH", "/me", { name: nameVal, ...(org ? { gender: genderVal, phone: phoneVal.trim() ? phoneVal : null } : {}) });
      await Promise.all([reloadProfile(), reload()]);
      setName(null);
      setPhone(null);
      setGender(null);
      setPMsg({ tone: "ok", text: "Profile saved." });
    } catch (err) {
      if (err instanceof RequestError) {
        setPFields(err.fields ?? {});
        setPMsg({ tone: "error", text: err.message });
      }
    } finally {
      setSaving(false);
    }
  }

  async function sendCode() {
    setEBusy(true);
    setEMsg(undefined);
    try {
      await api("POST", "/me/email/verify/send");
      setCodeSent(true);
      setCode("");
      setEMsg({ tone: "ok", text: `We emailed a 6-digit code to ${emailState?.email}. It expires in a few minutes.` });
    } catch (err) {
      setEMsg({ tone: "error", text: err instanceof RequestError ? err.message : "The code could not be sent. Try again." });
    } finally {
      setEBusy(false);
    }
  }

  async function verifyEmail(e: React.FormEvent) {
    e.preventDefault();
    setEBusy(true);
    setEMsg(undefined);
    try {
      setEmailState(await api("POST", "/me/email/verify", { code }));
      setCodeSent(false);
      setCode("");
      await reload();
    } catch (err) {
      setEMsg({ tone: "error", text: err instanceof RequestError ? err.message : "That code did not work. Try again." });
    } finally {
      setEBusy(false);
    }
  }


  return (
    <div className="grid gap-5 lg:grid-cols-[210px_minmax(0,1fr)]">
      <nav aria-label="On this page" className="hidden lg:block">
        <ul className="sticky top-[84px] flex flex-col gap-1 rounded-[22px] bg-white p-2 shadow-soft">
          {[
            { id: "profile", t: "Profile", show: true },
            { id: "wishes", t: "Ride wishes", show: !!org },
            { id: "email", t: "Email", show: true },
            { id: "work", t: "Work details", show: !!org },
            { id: "private", t: "Private details", show: !!org },
            { id: "emergency", t: "Emergency contacts", show: !!org && !isAdmin },
          ].filter((x) => x.show).map((x) => (
            <li key={x.id}><a href={`#${x.id}`} className="block rounded-xl px-3 py-2 text-sm font-bold text-muted transition-colors hover:bg-surface hover:text-ink">{x.t}</a></li>
          ))}
        </ul>
      </nav>
      <div className="flex min-w-0 flex-col gap-5">
        <Section id="profile" tone="lime" icon="user" title="Profile" sub={org ? "This is how colleagues see you. Your phone number stays private." : "Your name as RYDO staff and colleagues see it."}>
          <form onSubmit={saveProfile} className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="p-name" label="Name" required value={nameVal} onChange={(e) => setName(e.target.value)} error={pFields.name} />
              {org && <Input id="p-phone" label="Phone (private)" value={phoneVal} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" error={pFields.phone} />}
            </div>
            {org && (
              <Select id="p-gender" label="Gender (only used for women-only rides)" value={genderVal} onChange={(e) => setGender(e.target.value)}>
                <option value="UNDISCLOSED">Prefer not to say</option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </Select>
            )}
            {pMsg && <Notice tone={pMsg.tone}>{pMsg.text}</Notice>}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" loading={saving}>Save profile</Button>
              {profile?.photoUrl && <Button type="button" variant="ghost" onClick={removePhoto}>Remove photo</Button>}
            </div>
          </form>
        </Section>

        {org && (
          <Section id="wishes" icon="car" title="Ride Wishes" sub="What you like in a ride. Drivers whose ride rules match show it on their ride, and come a little higher in Find a ride.">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ride wishes">
              {RIDE_PREFERENCE_KEYS.map((k) => {
                const on = !!wishes?.[k];
                return (
                  <button key={k} type="button" aria-pressed={on} disabled={!wishes} onClick={() => toggleWish(k)} className={`h-10 rounded-full px-4 text-sm font-extrabold transition-colors ${on ? "bg-ink text-lime" : "bg-surface-2 text-muted hover:text-ink"}`}>
                    {on ? "✓ " : ""}{RIDE_PREFERENCE_LABEL[k]}
                  </button>
                );
              })}
            </div>
          </Section>
        )}

        <Section id="email" icon="shield" title="Email" sub={emailState?.email ?? me?.user.email} aside={emailState && <Badge tone={emailState.verified ? "success" : "warning"}>{emailState.verified ? "Verified" : "Not verified"}</Badge>}>
          {emailState?.verified ? (
            <Notice tone="ok">Your email is verified{emailState.verifiedAt ? ` (${new Date(emailState.verifiedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })})` : ""}. Your company can trust it is really yours.</Notice>
          ) : emailState ? (
            <>
              <p className="text-sm text-muted">Verify your email so your company knows this account is really yours. We email you a 6-digit code.</p>
              {codeSent ? (
                <form onSubmit={verifyEmail} className="flex flex-wrap items-end gap-3">
                  <div className="w-44">
                    <Input id="email-code" label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" />
                  </div>
                  <Button type="submit" loading={eBusy} disabled={code.length !== 6}>Verify email</Button>
                  <Button type="button" variant="ghost" disabled={eBusy} onClick={sendCode}>Send a new code</Button>
                </form>
              ) : (
                <Button className="self-start" loading={eBusy} onClick={sendCode}>Send verification code</Button>
              )}
            </>
          ) : null}
          {eMsg && <Notice tone={eMsg.tone}>{eMsg.text}</Notice>}
        </Section>
        {org && <ProfileDetailsForm />}
        {org && !isAdmin && <EmergencyContacts />}
      </div>

    </div>
  );
}

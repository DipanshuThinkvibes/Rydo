"use client";

import { useEffect, useState } from "react";
import { BLOOD_GROUPS, type ProfileDetails } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { Button, Input, Notice, Select } from "@/components/ui";
import { Icon } from "@/components/icons";

type Msg = { tone: "ok" | "error"; text: string } | undefined;
type Form = Record<string, string>;


const fromDetails = (d: ProfileDetails): Form => ({
  designation: d.work.designation ?? "",
  department: d.work.department ?? "",
  office: d.work.office ?? "",
  managerName: d.work.managerName ?? "",
  managerEmail: d.work.managerEmail ?? "",
  dateOfBirth: d.personal.dateOfBirth ?? "",
  bloodGroup: d.personal.bloodGroup ?? "",
  homeAddress: d.personal.homeAddress ?? "",
  altPhone: d.alternate.altPhone ?? "",
  personalEmail: d.alternate.personalEmail ?? "",
});

/** Edit profile extras: work details, personal details and an alternate contact. All private to you (work details: you and HR). */
export function ProfileDetailsForm() {
  const [d, setD] = useState<ProfileDetails | null>(null);
  const [f, setF] = useState<Form>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ProfileDetails>("GET", "/me/profile-details").then((r) => { setD(r); setF(fromDetails(r)); }, () => setMsg({ tone: "error", text: "Could not load your details." }));
  }, []);
  if (!d) return msg ? <Notice tone="error">{msg.text}</Notice> : null;

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const err = (k: string) => fields[k];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setMsg(undefined);
    try {
      const r = await api<ProfileDetails>("PATCH", "/me/profile-details", {
        ...(d!.work.editable ? { work: { designation: f.designation, department: f.department, office: f.office, managerName: f.managerName, managerEmail: f.managerEmail } } : {}),
        personal: { dateOfBirth: f.dateOfBirth, bloodGroup: f.bloodGroup, homeAddress: f.homeAddress },
        alternate: { altPhone: f.altPhone, personalEmail: f.personalEmail },
      });
      setD(r);
      setF(fromDetails(r));
      setMsg({ tone: "ok", text: "Details saved." });
    } catch (x) {
      if (x instanceof RequestError) {
        setFields(x.fields ?? {});
        setMsg({ tone: "error", text: x.fields ? "Please fix the highlighted fields." : x.message });
      }
    } finally {
      setBusy(false);
    }
  }

  const w = d.work;
  const workRows: [string, string | null][] = [["Job title", w.designation], ["Department", w.department], ["Office", w.office], ["Reporting manager", w.managerName], ["Manager's email", w.managerEmail]];
  return (
    <>
      <section id="work" className="scroll-mt-28 overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-line">
        <div className="relative flex flex-wrap items-center gap-4 overflow-hidden bg-ink px-5 py-5 text-white sm:px-6">
          <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-lime/20 blur-3xl" />
          <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-[#DCE6FF] text-[#1E3A8A]"><Icon name="building" size={20} /></span>
          <span className="relative min-w-0 flex-1"><span className="block text-lg font-extrabold">Work details</span><span className="text-sm text-[#B8C2D6]">{w.editable ? "Your role at the company. Your HR sees these." : "From your company records. Ask HR to change them."}</span></span>
          {w.employeeId && <span className="relative rounded-2xl bg-white/10 px-4 py-2 text-right ring-1 ring-white/15"><span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#8F9BB3]">Employee ID</span><span className="font-extrabold tracking-wider text-lime">{w.employeeId}</span></span>}
        </div>
        {w.editable ? (
          <form onSubmit={save} noValidate className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <Input id="pd-des" label="Job title" value={f.designation} onChange={set("designation")} error={err("work.designation")} />
            <Input id="pd-dep" label="Department" value={f.department} onChange={set("department")} error={err("work.department")} />
            <Input id="pd-off" label="Office" value={f.office} onChange={set("office")} error={err("work.office")} />
            <Input id="pd-mgr" label="Reporting manager" value={f.managerName} onChange={set("managerName")} error={err("work.managerName")} />
            <Input id="pd-mgre" label="Manager's work email" type="email" value={f.managerEmail} onChange={set("managerEmail")} error={err("work.managerEmail")} />
            <div className="flex items-end justify-end"><Button type="submit" loading={busy} className="h-12 px-6">Save work details</Button></div>
          </form>
        ) : (
          <dl className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-3">
            {workRows.map(([k, v]) => (
              <div key={k} className={`bg-white px-5 py-4 sm:px-6 ${k === "Manager's email" ? "sm:col-span-2" : ""}`}>
                <dt className="text-xs font-bold uppercase tracking-wider text-muted">{k}</dt>
                <dd className={`mt-1 truncate font-extrabold ${v ? "" : "text-muted/60"}`}>{v ?? "Not on record"}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section id="private" className="scroll-mt-28 overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-line">
        <div className="relative flex flex-wrap items-center gap-4 overflow-hidden bg-ink px-5 py-5 text-white sm:px-6">
          <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-lime/20 blur-3xl" />
          <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#5B21B6]"><Icon name="shield" size={20} /></span>
          <span className="relative min-w-0 flex-1"><span className="block text-lg font-extrabold">Private details</span><span className="text-sm text-[#B8C2D6]">Only you see these. Never shown to other employees.</span></span>
        </div>
        <form onSubmit={save} noValidate className="flex flex-col gap-6 p-5 sm:p-6">
          <div className="flex flex-col gap-3">
            <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[2px] text-muted"><Icon name="user" size={14} /> About you</p>
            <div className="grid gap-4 sm:grid-cols-[1fr_1fr_2fr]">
              <Input id="pd-dob" label="Date of birth" type="date" max={new Date().toISOString().slice(0, 10)} value={f.dateOfBirth} onChange={set("dateOfBirth")} error={err("personal.dateOfBirth")} />
              <Select id="pd-blood" label="Blood group" value={f.bloodGroup} onChange={set("bloodGroup")}>
                <option value="">Not set</option>
                {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
              <Input id="pd-addr" label="Home address" placeholder="House, street, area, city" value={f.homeAddress} onChange={set("homeAddress")} error={err("personal.homeAddress")} />
            </div>
          </div>
          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[2px] text-muted"><Icon name="phone" size={14} /> Another way to reach you</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="pd-alt" label="Second phone number" inputMode="tel" placeholder="+91 98765 43210" value={f.altPhone} onChange={set("altPhone")} error={err("alternate.altPhone")} />
              <Input id="pd-pemail" label="Personal email" type="email" placeholder="you@gmail.com" value={f.personalEmail} onChange={set("personalEmail")} error={err("alternate.personalEmail")} />
            </div>
          </div>
          {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
          <div className="flex justify-end"><Button type="submit" loading={busy} className="h-12 px-8">Save private details</Button></div>
        </form>
      </section>
    </>
  );
}

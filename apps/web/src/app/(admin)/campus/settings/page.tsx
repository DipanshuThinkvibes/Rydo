"use client";

import { useCallback, useEffect, useState } from "react";
import type { CampusSettings } from "@rydo/shared";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge, Button, Card, Input, Notice, Skeleton, Toggle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { CampusGate, CampusHero, useCampusRoles, useRunner } from "@/components/campus-bits";

interface SettingsData {
  settings: CampusSettings & { goLiveAt: string | null };
  holidays: { id: string; date: string; name: string }[];
  license: { seatLimit: number | null; vehicleLimit: number | null; endsAt: string | null };
}
const dayParts = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return { day: d.getDate(), month: d.toLocaleDateString("en-IN", { month: "short" }), weekday: d.toLocaleDateString("en-IN", { weekday: "short" }) };
};

/** W-16 Settings: school rules and holidays. Every change goes to the activity log. */
export default function CampusSettingsPage() {
  const { org } = useSession();
  const { transport } = useCampusRoles();
  const [data, setData] = useState<SettingsData>();
  const [rules, setRules] = useState<CampusSettings>();
  const [holiday, setHoliday] = useState({ date: "", name: "", notifyParents: true });
  const load = useCallback(() => api<SettingsData>("GET", "/admin/campus/settings").then((d) => {
    setData(d);
    setRules({
      handoverCodeUpToClass: d.settings.handoverCodeUpToClass,
      maxRideMinutes: d.settings.maxRideMinutes,
      alertStopsBefore: d.settings.alertStopsBefore,
      womanAttendantRequired: d.settings.womanAttendantRequired,
      morningShiftStart: d.settings.morningShiftStart,
      afternoonShiftEnd: d.settings.afternoonShiftEnd,
    });
  }), []);
  const { busy, msg, setMsg, fields, run } = useRunner(load);
  useEffect(() => {
    if (org) load().catch(() => setMsg({ tone: "error", text: "Could not load settings." }));
  }, [org, load, setMsg]);

  const num = (k: keyof CampusSettings) => (e: React.ChangeEvent<HTMLInputElement>) => {
    if (rules) setRules({ ...rules, [k]: Number(e.target.value) });
  };

  return (
    <CampusGate>
      <section className="flex max-w-6xl flex-col gap-6">
        <CampusHero title="Rules & holidays" />
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
        {!data || !rules ? (
          <Skeleton className="h-96" />
        ) : (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.22fr)_minmax(0,.9fr)]">
            <Card title="School rules" icon="shield" tone="blue" sub="One safe operating standard for every route and every child." className="overflow-hidden">
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(() => api("PUT", "/admin/campus/settings", rules), "Rules saved.");
                }}
              >
                <div className="mb-1 flex items-center justify-between rounded-2xl bg-[#F3F7FF] px-4 py-3 ring-1 ring-[#DCE6FF]">
                  <span className="flex items-center gap-2 text-sm font-extrabold text-[#1E3A8A]"><Icon name="shield" size={17} />Safety defaults</span>
                  <Badge tone="info">{transport ? "Editable" : "View only"}</Badge>
                </div>
                <fieldset disabled={!transport} className="grid gap-4 sm:grid-cols-2">
                  <RuleBox icon="key" title="Handover code" hint="Young children are given only to a listed person who shows the parent's daily code.">
                    <Input id="r-code" label="Needed up to class" type="number" min={0} max={12} value={rules.handoverCodeUpToClass} onChange={num("handoverCodeUpToClass")} error={fields.handoverCodeUpToClass} />
                  </RuleBox>
                  <RuleBox icon="bell" title="Bus is near" hint="When parents get the &quot;bus is near&quot; alert.">
                    <Input id="r-alert" label="Stops before theirs" type="number" min={1} max={5} value={rules.alertStopsBefore} onChange={num("alertStopsBefore")} error={fields.alertStopsBefore} />
                  </RuleBox>
                  <RuleBox icon="clock" title="Longest ride" hint="Routes longer than this are flagged.">
                    <Input id="r-ride" label="Minutes" type="number" min={15} max={180} value={rules.maxRideMinutes} onChange={num("maxRideMinutes")} error={fields.maxRideMinutes} />
                  </RuleBox>
                  <RuleBox icon="calendar" title="School day" hint="Morning arrival and afternoon leaving time.">
                    <div className="grid grid-cols-2 gap-2">
                      <Input id="r-morning" label="Starts" type="time" value={rules.morningShiftStart} onChange={(e) => setRules({ ...rules, morningShiftStart: e.target.value })} error={fields.morningShiftStart} />
                      <Input id="r-afternoon" label="Ends" type="time" value={rules.afternoonShiftEnd} onChange={(e) => setRules({ ...rules, afternoonShiftEnd: e.target.value })} error={fields.afternoonShiftEnd} />
                    </div>
                  </RuleBox>
                  <div className="rounded-2xl bg-surface-2 px-4 py-2 sm:col-span-2">
                    <Toggle label="A woman attendant on every bus" hint="Recommended for school buses." checked={rules.womanAttendantRequired} onChange={(v) => setRules({ ...rules, womanAttendantRequired: v })} />
                  </div>
                </fieldset>
                {transport && <Button type="submit" className="self-start shadow-sm" loading={busy}><Icon name="check" size={16} />Save rules</Button>}
              </form>
            </Card>

            <div className="flex flex-col gap-6">
              <Card title="Holidays" icon="calendar" tone="violet" sub="No trips are created on these days." aside={<Badge tone="violet">{data.holidays.length} {data.holidays.length === 1 ? "day" : "days"}</Badge>} className="overflow-hidden">
                {data.holidays.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-surface-2 px-5 py-8 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-violet-700 shadow-sm"><Icon name="calendar" size={22} /></span>
                    <p className="mt-3 font-extrabold">Your calendar is clear</p>
                    <p className="mt-1 max-w-xs text-xs text-muted">Add a school holiday and routes will automatically pause for that date.</p>
                  </div>
                ) : (
                  <ul className="relative flex flex-col gap-2 before:absolute before:bottom-4 before:left-6 before:top-4 before:w-px before:bg-line">
                    {data.holidays.map((h) => {
                      const p = dayParts(h.date);
                      return (
                        <li key={h.id} className="group relative flex items-center gap-3 rounded-2xl border border-line bg-white p-2.5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-soft">
                          <span className="relative z-10 flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-ink text-white shadow-sm ring-4 ring-white">
                            <span className="text-[10px] font-extrabold uppercase text-lime">{p.month}</span>
                            <span className="text-lg font-extrabold leading-none">{p.day}</span>
                          </span>
                          <span className="flex flex-1 flex-col">
                            <span className="font-extrabold">{h.name}</span>
                            <span className="text-xs text-muted">{p.weekday} · {h.date}</span>
                          </span>
                          {transport && <button type="button" aria-label={`Remove ${h.name}`} className="rounded-xl p-2 text-muted opacity-60 transition hover:bg-danger/10 hover:text-danger hover:opacity-100" disabled={busy} onClick={() => run(() => api("DELETE", `/admin/campus/holidays/${h.id}`), "Holiday removed.")}><Icon name="x" size={16} /></button>}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {transport && (
                  <form
                    className="mt-5 grid min-w-0 items-end gap-3 rounded-2xl bg-gradient-to-br from-[#F7F3FF] to-[#FBFAFF] p-4 ring-1 ring-[#EDE9FE] sm:grid-cols-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await run(() => api("POST", "/admin/campus/holidays", holiday), holiday.notifyParents ? "Holiday added. Parents have been notified." : "Holiday added.")) setHoliday({ date: "", name: "", notifyParents: true });
                    }}
                  >
                    <div className="sm:col-span-2"><p className="text-sm font-extrabold text-violet-900">Add a school holiday</p><p className="mt-0.5 text-xs text-muted">This date will be excluded from route planning.</p></div>
                    <Input id="h-date" label="Date" type="date" required value={holiday.date} onChange={(e) => setHoliday({ ...holiday, date: e.target.value })} error={fields.date} />
                    <Input id="h-name" label="Name" placeholder="Diwali break" required value={holiday.name} onChange={(e) => setHoliday({ ...holiday, name: e.target.value })} error={fields.name} />
                    <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-white px-3 py-3 ring-1 ring-[#EDE9FE] sm:col-span-2">
                      <input type="checkbox" checked={holiday.notifyParents} onChange={(e) => setHoliday({ ...holiday, notifyParents: e.target.checked })} className="mt-0.5 h-4 w-4 accent-violet-700" />
                      <span><span className="block text-sm font-extrabold text-violet-900">Notify parents</span><span className="mt-0.5 block text-xs text-muted">Send an in-app, phone push, and email notification to approved parents with active transport.</span></span>
                    </label>
                    <Button type="submit" className="sm:col-span-2 bg-violet-700 hover:bg-violet-800" disabled={busy}><Icon name="plus" size={16} />Add holiday</Button>
                  </form>
                )}
              </Card>

              <Card title="RYDO Campus licence" icon="badge" tone="lime" sub="Your current transport plan at a glance.">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <LicStat label="Students" value={data.license.seatLimit ?? "No limit"} />
                  <LicStat label="Buses" value={data.license.vehicleLimit ?? "No limit"} />
                  <LicStat label="Ends" value={data.license.endsAt ? new Date(data.license.endsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "No end date"} />
                </div>
                <p className="mt-3 flex items-center gap-2 text-xs text-muted"><Badge tone="info">RYDO</Badge>RYDO manages the licence. Contact RYDO to change it.</p>
              </Card>
            </div>
          </div>
        )}
      </section>
    </CampusGate>
  );
}

function RuleBox({ icon, title, hint, children }: { icon: "key" | "bell" | "clock" | "calendar"; title: string; hint: string; children: React.ReactNode }) {
  const iconTone = { key: "bg-[#EDE9FE] text-violet-700", bell: "bg-[#FEF3C7] text-amber-700", clock: "bg-[#DCFCE7] text-green-700", calendar: "bg-[#DCE6FF] text-blue-700" }[icon];
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-gradient-to-br from-white to-surface-2 p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-soft">
      <span className="flex items-center gap-3">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${iconTone}`}><Icon name={icon} size={17} /></span>
        <span className="font-extrabold">{title}</span>
      </span>
      <span className="text-xs text-muted">{hint}</span>
      {children}
    </div>
  );
}

function LicStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-surface-2 p-3">
      <span className="text-lg font-extrabold">{value}</span>
      <span className="text-xs font-bold text-muted">{label}</span>
    </div>
  );
}

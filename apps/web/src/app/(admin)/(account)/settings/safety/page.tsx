"use client";

import Link from "next/link";
import { useSession } from "@/lib/session";
import { Notice } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { useAccount, usePersonas } from "@/components/account-hub";
import { EmergencyContacts } from "@/components/emergency-contacts";

/** Safety and privacy for riders and drivers: how ready you are, who is told in an emergency, and what others can see. */
export default function SafetyPage() {
  const { org, isAdmin } = useSession();
  const { profile, emailState } = useAccount();
  const personas = usePersonas();
  const isDriver = personas.includes("DRIVER");

  if (!org) return <Notice tone="error">Safety settings belong to a company. Sign in to a company account to see them.</Notice>;
  if (isAdmin) return <Notice tone="error">Safety and privacy is for rider and driver accounts.</Notice>;

  const checks: { done: boolean; t: string; href: string }[] = [
    { done: !!profile?.photoUrl, t: "Profile photo, so people know it is you", href: "/account" },
    { done: !!emailState?.verified, t: "Email verified", href: "/account" },
    { done: (profile?.emergencyContacts ?? 0) > 0, t: "At least one emergency contact", href: "#emergency" },
  ];
  const ready = checks.filter((c) => c.done).length;
  const pct = Math.round((ready / checks.length) * 100);

  const sos: { icon: IconName; t: string; d: string }[] = [
    { icon: "alert", t: "Press SOS", d: "On a live ride, hold the red SOS button." },
    { icon: "shield", t: "Your company is alerted", d: "Its safety team sees where you are, right away." },
    { icon: "phone", t: "Your contacts are told", d: "They get a link to follow the trip live." },
  ];
  const privacy: { icon: IconName; t: string; d: string }[] = [
    { icon: "phone", t: "Phone number", d: "Private. Never shown to other employees." },
    { icon: "badge", t: "ID proof", d: "Only the last 4 characters are kept, seen by your HR only." },
    { icon: "route", t: "Your location", d: "Only people on the same ride, and only during the trip." },
    ...(isDriver ? [{ icon: "car" as IconName, t: "Your vehicle", d: "Riders on your ride see car, plate and colour to find you." }] : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <div className="relative flex animate-rise flex-wrap items-center gap-6 overflow-hidden rounded-[28px] bg-ink p-6 text-white shadow-lift sm:p-8">
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-lime/15 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/4 h-56 w-56 rounded-full bg-[#2563eb]/20 blur-3xl" />
        <div className="relative flex h-28 w-28 shrink-0 items-center justify-center rounded-full" style={{ background: `conic-gradient(#C8F560 ${pct * 3.6}deg, rgba(255,255,255,.12) 0deg)` }}>
          <span className="flex h-[92px] w-[92px] flex-col items-center justify-center rounded-full bg-ink">
            <span className="text-3xl font-extrabold">{pct}%</span>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-lime">ready</span>
          </span>
        </div>
        <div className="relative min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-[3px] text-lime">Safety and privacy</p>
          <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">{ready === checks.length ? "You are all set" : "A few steps to ride safer"}</h1>
          <ul className="mt-3 flex flex-col gap-1.5 text-sm">
            {checks.map((c) => (
              <li key={c.t}>
                <Link href={c.href} className="flex items-center gap-2.5 hover:underline">
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${c.done ? "bg-lime text-ink" : "bg-white/15 text-white"}`}><Icon name={c.done ? "check" : "minus"} size={11} /></span>
                  <span className={c.done ? "text-[#B8C2D6] line-through" : "font-bold"}>{c.t}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-extrabold">If something goes wrong</h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {sos.map((s, i) => (
            <li key={s.t} style={{ animationDelay: `${i * 60}ms` }} className="relative flex animate-rise flex-col gap-2 rounded-[22px] bg-white p-5 shadow-soft">
              <span className="absolute right-4 top-4 text-3xl font-extrabold text-line-strong">{i + 1}</span>
              <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${i === 0 ? "bg-danger text-white" : "bg-surface-2"}`}><Icon name={s.icon} size={20} /></span>
              <span className="font-extrabold">{s.t}</span>
              <span className="text-sm text-muted">{s.d}</span>
            </li>
          ))}
        </ol>
      </div>

      <EmergencyContacts />

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-extrabold">What others can see</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {privacy.map((p) => (
            <div key={p.t} className="flex items-start gap-3 rounded-[22px] bg-white p-4 shadow-soft">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-bg text-success"><Icon name={p.icon} size={18} /></span>
              <span><span className="block font-extrabold">{p.t}</span><span className="text-sm text-muted">{p.d}</span></span>
            </div>
          ))}
        </div>
      </div>

      <Link href="/issues" className="group flex items-center gap-4 rounded-[22px] bg-white p-5 shadow-soft transition-shadow hover:shadow-lift">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFEDD5] text-[#9A3412]"><Icon name="flag" size={20} /></span>
        <span className="min-w-0 flex-1"><span className="block font-extrabold">Report an issue</span><span className="text-sm text-muted">Something felt wrong on a ride? Tell your company or RYDO.</span></span>
        <Icon name="arrowRight" size={18} className="text-muted transition-transform group-hover:translate-x-1" />
      </Link>
    </div>
  );
}

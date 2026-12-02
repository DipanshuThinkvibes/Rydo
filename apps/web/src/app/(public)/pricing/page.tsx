import type { Metadata } from "next";
import Link from "next/link";
import { PublicHero } from "@/components/legal";

export const metadata: Metadata = { title: "Pricing" };

export default function Pricing() {
  return (
    <>
    <PublicHero eyebrow="Pricing" title="Simple: it is free." intro="No plans to pick and no payments between riders and drivers." />
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-8">
      <div className="rounded-[28px] bg-white p-8 shadow-lift ring-1 ring-line/70">
        <p className="w-fit rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-[2px]">Right now</p>
        <p className="mt-2 text-5xl font-extrabold">Free</p>
        <p className="mt-3 text-muted">RYDO is free for companies and employees during this period. There are no plans to choose, no payments to make and no in-app payments between riders and drivers.</p>
        <ul className="mt-5 flex flex-col gap-2 text-sm">
          {["Unlimited rides and bookings", "Live trips, SOS, chat and ratings", "Admin dashboard, reports and surveys", "Support from the RYDO team"].map((x) => (
            <li key={x} className="flex items-center gap-2.5 font-bold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-lime text-xs">✓</span> {x}</li>
          ))}
        </ul>
        <Link href="/contact" className="mt-6 inline-flex h-12 items-center rounded-full bg-ink px-6 font-extrabold text-white">Bring RYDO to your company</Link>
      </div>
      <p className="mt-5 text-sm text-muted">Fuel cost-sharing is shown only as an estimate to help riders and drivers agree between themselves. If paid plans are introduced later, companies will be told well in advance.</p>
    </div>
    </>
  );
}

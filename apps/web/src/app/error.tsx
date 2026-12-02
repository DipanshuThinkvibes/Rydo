"use client";

import Link from "next/link";
import { Logo } from "@/components/ui";

/** Shown if a page crashes. The user can try again without losing their place. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="relative flex flex-1 flex-col items-center justify-center gap-5 overflow-hidden bg-ink px-4 py-20 text-center text-white">
      <span aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-lime/15 blur-3xl" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-[#2563eb]/20 blur-3xl" />
      <Logo light />
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Something went wrong.</h1>
      <p className="max-w-md text-[#B8C2D6]">We could not show this page. Please try again. If it keeps happening, let us know through Contact us.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="inline-flex h-12 items-center rounded-full bg-lime px-7 font-extrabold text-ink">Try again</button>
        <Link href="/welcome" className="inline-flex h-12 items-center rounded-full border-[1.5px] border-white/25 px-7 font-extrabold hover:bg-white/10">Home</Link>
      </div>
    </main>
  );
}

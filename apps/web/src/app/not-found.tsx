import Link from "next/link";
import { Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <main id="main" className="relative flex flex-1 flex-col items-center justify-center gap-5 overflow-hidden bg-ink px-4 py-20 text-center text-white">
      <span aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-lime/15 blur-3xl" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-[#2563eb]/20 blur-3xl" />
      <Logo light />
      <p className="text-sm font-extrabold uppercase tracking-[3px] text-lime">Error 404</p>
      <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">This page took a wrong turn.</h1>
      <p className="max-w-md text-[#B8C2D6]">The page you are looking for does not exist or has moved. Let us get you back on the route.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/welcome" className="inline-flex h-12 items-center rounded-full bg-lime px-7 font-extrabold text-ink">Go to the home page</Link>
        <Link href="/sign-in" className="inline-flex h-12 items-center rounded-full border-[1.5px] border-white/25 px-7 font-extrabold hover:bg-white/10">Log in</Link>
      </div>
    </main>
  );
}

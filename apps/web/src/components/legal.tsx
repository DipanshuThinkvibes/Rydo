import Link from "next/link";

/** The dark banner at the top of every public page, like the welcome page. */
export function PublicHero({ eyebrow, title, intro, children }: { eyebrow?: string; title: React.ReactNode; intro?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="px-3 pt-3 sm:px-5">
      <div className="relative mx-auto max-w-7xl overflow-hidden rounded-[36px] bg-ink text-white shadow-lift">
        <span aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-lime/20 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-[#2563eb]/25 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[.07] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:22px_22px]" />
        <div className="relative mx-auto flex max-w-5xl flex-col gap-4 px-6 py-14 sm:px-10 lg:py-16">
          {eyebrow && <p className="w-fit rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-[2px] text-ink">{eyebrow}</p>}
          <h1 className="max-w-3xl text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">{title}</h1>
          {intro && <p className="max-w-2xl text-lg text-[#B8C2D6]">{intro}</p>}
          {children}
        </div>
      </div>
    </section>
  );
}

/** Reading layout for text pages (privacy, terms, about, FAQ). */
export function Doc({ title, intro, updated, draft = false, children }: { title: string; intro?: string; updated?: string; draft?: boolean; children: React.ReactNode }) {
  return (
    <>
      <PublicHero eyebrow="RYDO" title={title} intro={intro}>
        {updated && <p className="text-sm text-[#8F9BB3]">Last updated {updated}</p>}
      </PublicHero>
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
        {draft && (
          <p role="note" className="mb-8 rounded-2xl bg-warning-bg px-4 py-3 text-sm font-bold text-warning">
            Draft for review. This text describes how RYDO works today. Have your legal team review it before launch.
          </p>
        )}
        <div className="flex flex-col gap-5">{children}</div>
        <p className="mt-10 rounded-[24px] bg-surface px-6 py-5 text-sm text-muted">
          Questions? <Link href="/contact" className="font-extrabold text-ink underline">Contact us</Link>.
        </p>
      </div>
    </>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[24px] bg-white p-6 shadow-soft ring-1 ring-line/70">
      <h2 className="flex items-center gap-2.5 text-xl font-extrabold"><span aria-hidden="true" className="h-5 w-1.5 rounded-full bg-lime" />{title}</h2>
      <div className="mt-3 flex flex-col gap-3 text-sm leading-relaxed text-ink/85 [&_li]:ml-5 [&_li]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1.5">{children}</div>
    </section>
  );
}

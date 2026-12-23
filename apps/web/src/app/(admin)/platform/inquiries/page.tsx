"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { INQUIRY_STATUSES, INQUIRY_STATUS_LABEL, type InquiryStatusName } from "@rydo/shared";
import { apiWithMeta } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import { Avatar, Badge, EmptyState, Notice, PageHeader, Segmented, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ENQUIRY_EDGE, ENQUIRY_TONE, StatusPicker, type Enquiry } from "@/components/enquiry-bits";

interface Meta { nextCursor: string | null; counts: Record<InquiryStatusName, number> }

/** Companies that asked for RYDO: talk, mark qualified (the form link is emailed), receive the form, create the client. */
export default function EnquiriesPage() {
  const { me } = useSession();
  const [filter, setFilter] = useState<"" | InquiryStatusName>("");
  const [items, setItems] = useState<Enquiry[] | null>(null);
  const [meta, setMeta] = useState<Meta>();
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();

  const fetchPage = useCallback((cursor?: string) => {
    const q = new URLSearchParams({ limit: "20", ...(filter ? { status: filter } : {}), ...(cursor ? { cursor } : {}) });
    return apiWithMeta<Enquiry[], Meta>("GET", `/admin/platform/inquiries?${q}`);
  }, [filter]);
  const load = useCallback(
    (cursor?: string) =>
      fetchPage(cursor).then(
        (r) => {
          setItems((cur) => (cursor && cur ? [...cur, ...r.data] : r.data));
          setMeta(r.meta);
        },
        () => setMsg({ tone: "error", text: "Could not load enquiries." }),
      ),
    [fetchPage],
  );
  useEffect(() => {
    if (me?.user.isPlatformAdmin) void load();
  }, [me, load]);

  const c = meta?.counts;
  const options: { value: "" | InquiryStatusName; label: string }[] = [{ value: "", label: "All" }, ...INQUIRY_STATUSES.map((s) => ({ value: s, label: `${INQUIRY_STATUS_LABEL[s].split(":")[0]}${c ? ` (${c[s]})` : ""}` }))];

  return (
    <section className="flex w-full flex-col gap-5">
      <PageHeader title="Enquiries" sub="Companies that asked for RYDO. Set the status as you go: Qualified emails them the onboarding form; once it is back, create the client from it." />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["NEW", "COMPLETED", "FORM_RECEIVED", "ONBOARDED"] as const).map((s, i) => (
          <button key={s} type="button" onClick={() => setFilter(filter === s ? "" : s)} style={{ animationDelay: `${i * 40}ms` }} className={`flex animate-rise flex-col gap-1 rounded-[20px] p-4 text-left shadow-soft transition-all ${filter === s ? "bg-ink text-white" : "bg-white hover:-translate-y-0.5"}`}>
            <span className="text-3xl font-extrabold tabular-nums">{c?.[s] ?? "–"}</span>
            <span className={`text-base font-extrabold ${filter === s ? "text-lime" : "text-ink/80"}`}>{INQUIRY_STATUS_LABEL[s].split(":")[0]}</span>
          </button>
        ))}
      </div>

      <div>
        <Segmented label="Status" value={filter} onChange={setFilter} options={options} />
      </div>

      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
      {!items && <Skeleton className="h-28" />}
      {items?.length === 0 && <EmptyState icon="clipboard" title="No Enquiries Here">New enquiries from the website show up here, and you are notified by email.</EmptyState>}

      <ul className="flex flex-col gap-3">
        {items?.map((e, i) => (
          <li key={e.id} style={{ animationDelay: `${i * 30}ms` }} className={`flex animate-rise flex-wrap items-center gap-4 rounded-[24px] border-l-4 ${ENQUIRY_EDGE[e.status]} bg-white p-4 shadow-soft ring-1 ring-line/70 transition-all hover:-translate-y-0.5 hover:shadow-lift`}>
            <Avatar name={e.companyName} tone="ink" size={46} />
            <Link href={`/platform/inquiries/${e.id}`} className="min-w-0 flex-[1_1_240px]">
              <span className="flex flex-wrap items-center gap-2 text-lg font-extrabold">{e.companyName} <Badge tone={ENQUIRY_TONE[e.status]}>{INQUIRY_STATUS_LABEL[e.status].split(":")[0]}</Badge></span>
              <span className="block truncate text-sm text-muted">{e.contactName}{e.contactDesignation ? ` (${e.contactDesignation})` : ""} · {e.workEmail} · {e.companySize} people{e.city ? ` · ${e.city}` : ""}</span>
              <span className="text-sm text-muted">Asked {fmtWhen(e.createdAt)}{e.status === "COMPLETED" && e.onboardingSentAt ? ` · form link sent ${fmtWhen(e.onboardingSentAt)}` : ""}{e.onboardingAt ? ` · form received ${fmtWhen(e.onboardingAt)}` : ""}</span>
            </Link>
            <StatusPicker
              e={e}
              onChanged={(r) => {
                setItems((cur) => cur?.map((x) => (x.id === r.id ? r : x)) ?? null);
                if (r.status === "COMPLETED") setMsg(r.formEmailed ? { tone: "ok", text: `Onboarding form link emailed to ${r.workEmail}.` } : { tone: "error", text: "Status saved, but the email could not be sent. Try again, or fill the form for them." });
                void fetchPage().then((x) => setMeta(x.meta));
              }}
            />
            <Link href={`/platform/inquiries/${e.id}`} aria-label={`Open ${e.companyName}`} className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface hover:bg-surface-2"><Icon name="arrowRight" size={18} /></Link>
          </li>
        ))}
      </ul>
      {meta?.nextCursor && <button type="button" className="self-center text-sm font-extrabold underline" onClick={() => load(meta.nextCursor!)}>Load more</button>}
    </section>
  );
}

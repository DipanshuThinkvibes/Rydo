"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { INQUIRY_STATUS_LABEL, ORG_DETAIL_LABEL, type OrgDetails } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { fmtWhen } from "@/lib/format";
import { Avatar, Badge, Button, Card, Notice, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { OnboardingFormFields } from "@/components/onboarding-form";
import { ENQUIRY_TONE, StatusPicker, type Enquiry } from "@/components/enquiry-bits";

/** One enquiry: who asked, the status picklist, the onboarding form (received, or filled by RYDO), and "Create client". */
export default function EnquiryPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useSession();
  const [e, setE] = useState<Enquiry | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string }>();
  const [filling, setFilling] = useState(false);

  const load = useCallback(() => api<Enquiry>("GET", `/admin/platform/inquiries/${id}`).then(setE, (x) => setMsg({ tone: "error", text: x instanceof RequestError ? x.message : "Could not load this enquiry." })), [id]);
  useEffect(() => {
    if (me?.user.isPlatformAdmin) void load();
  }, [me, load]);

  if (!me?.user.isPlatformAdmin) return <Notice tone="error">RYDO owner team only.</Notice>;
  if (!e) return msg ? <Notice tone="error">{msg.text}</Notice> : <Skeleton className="h-64" />;
  const f = e.onboarding;

  return (
    <section className="flex max-w-5xl flex-col gap-5">
      <Link href="/platform/inquiries" className="flex w-fit items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"><Icon name="arrowLeft" size={16} /> Enquiries</Link>

      <div className="relative flex animate-rise flex-wrap items-center gap-4 overflow-hidden rounded-[26px] bg-ink p-6 text-white shadow-lift">
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-lime/15 blur-3xl" />
        <Avatar name={e.companyName} tone="lime" size={60} />
        <div className="relative min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-[3px] text-lime">Enquiry</p>
          <h1 className="flex flex-wrap items-center gap-2 text-3xl font-extrabold">{e.companyName} <Badge tone={ENQUIRY_TONE[e.status]}>{INQUIRY_STATUS_LABEL[e.status].split(":")[0]}</Badge></h1>
          <p className="text-sm text-[#B8C2D6]">{e.contactName}{e.contactDesignation ? `, ${e.contactDesignation}` : ""} · {e.workEmail}{e.phone ? ` · ${e.phone}` : ""} · {e.companySize} people{e.city ? ` · ${e.city}` : ""} · asked {fmtWhen(e.createdAt)}</p>
        </div>
        <div className="relative rounded-2xl bg-white p-2 text-ink">
          <StatusPicker e={e} onChanged={(r) => { setE(r); if (r.status === "COMPLETED") setMsg(r.formEmailed ? { tone: "ok", text: `Onboarding form link emailed to ${r.workEmail}.` } : { tone: "error", text: "Status saved, but the email could not be sent." }); }} />
        </div>
      </div>

      {msg && <Notice tone={msg.tone} onClose={() => setMsg(undefined)}>{msg.text}</Notice>}
      {e.message && <Card><p className="text-xs font-extrabold uppercase tracking-[2px] text-muted">Their message</p><p className="mt-2">{e.message}</p></Card>}

      <ol className="grid gap-3 sm:grid-cols-4" aria-label="Onboarding steps">
        {[
          { t: "Talk to them", done: e.status !== "NEW" },
          { t: "Completed: form link sent", done: !!e.onboardingSentAt || !!f },
          { t: "Form received", done: !!f },
          { t: "Client created", done: e.status === "ONBOARDED" },
        ].map((s, i) => (
          <li key={s.t} className={`flex items-center gap-3 rounded-2xl p-3 ${s.done ? "bg-lime/40" : "bg-white shadow-soft"}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${s.done ? "bg-ink text-lime" : "bg-surface-2 text-muted"}`}>{s.done ? <Icon name="check" size={14} /> : i + 1}</span>
            <span className="text-sm font-extrabold">{s.t}</span>
          </li>
        ))}
      </ol>

      {e.status === "COMPLETED" && !f && (
        <Card className="flex flex-wrap items-center gap-3">
          <Icon name="mail" size={20} />
          <p className="min-w-0 flex-1 text-sm">The onboarding form link was emailed to <b>{e.workEmail}</b>{e.onboardingExpiresAt ? `; it works until ${fmtWhen(e.onboardingExpiresAt)}` : ""}. To send a new link, set the status to Contacted and back to Completed.</p>
        </Card>
      )}

      {e.status !== "ONBOARDED" && !filling && (
        <div className="flex flex-wrap gap-2">
          <Button variant={f ? "ghost" : "primary"} onClick={() => setFilling(true)}><Icon name="file" size={16} /> {f ? "Edit the onboarding form" : "Fill the onboarding form yourself"}</Button>
          {f && <Link href={`/platform/clients/new?inquiry=${e.id}`} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-lime px-5 text-sm font-extrabold text-ink shadow-[0_6px_16px_rgba(140,190,40,.28)]"><Icon name="plus" size={16} /> Create client from this form</Link>}
        </div>
      )}
      {e.status === "ONBOARDED" && e.organizationId && <Link href={`/platform/clients/${e.organizationId}`} className="inline-flex h-11 w-fit items-center gap-2 rounded-2xl bg-ink px-5 text-sm font-extrabold text-white">Open the client <Icon name="arrowRight" size={16} /></Link>}

      {filling ? (
        <OnboardingFormFields
          start={{ companyName: e.companyName, contactName: e.contactName, designation: e.contactDesignation, email: e.workEmail, phone: e.phone, companySize: e.companySize, city: e.city, value: f }}
          submitLabel="Save the onboarding form"
          onSubmit={async (form) => {
            setE(await api<Enquiry>("POST", `/admin/platform/inquiries/${e.id}/onboarding`, form));
            setFilling(false);
            setMsg({ tone: "ok", text: "Onboarding form saved. You can create the client now." });
          }}
        />
      ) : f ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon name="file" size={18} /> Registered details</h2>
            <dl className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(ORG_DETAIL_LABEL) as (keyof OrgDetails)[]).filter((k) => f.details[k] !== undefined && f.details[k] !== "").map((k) => (
                <div key={k} className={`rounded-2xl bg-surface p-3 ${k === "registeredAddress" || k === "legalName" ? "sm:col-span-2" : ""}`}>
                  <dt className="text-xs font-bold text-muted">{ORG_DETAIL_LABEL[k]}</dt>
                  <dd className="break-words font-extrabold">{String(f.details[k])}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <div className="flex flex-col gap-5">
            <Card className="flex flex-col gap-2 text-sm">
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon name="building" size={18} /> Company</h2>
              <p><b>{f.company.name}</b> · {f.company.employeeCount} employees · {f.company.emailDomains.join(", ")}</p>
              <p><span className="text-muted">Contact</span> <b>{f.contact.name}</b> · {f.contact.email} · {f.contact.phone}</p>
              <p><span className="text-muted">First admin</span> <b>{f.admin.name}</b> · {f.admin.email}</p>
            </Card>
            <Card className="flex flex-col gap-2 text-sm">
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon name="locate" size={18} /> Offices</h2>
              {f.offices.map((o) => <p key={o.name + o.address}><b>{o.name}</b> · <span className="text-muted">{o.address}</span></p>)}
            </Card>
          </div>
        </div>
      ) : null}
    </section>
  );
}

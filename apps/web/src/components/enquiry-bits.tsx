"use client";

import { useState } from "react";
import { INQUIRY_STATUSES, INQUIRY_STATUS_LABEL, type InquiryStatusName } from "@rydo/shared";
import type { BadgeTone } from "@/components/ui";
import { api, RequestError } from "@/lib/api";

export interface Enquiry {
  id: string;
  companyName: string;
  contactName: string;
  contactDesignation: string | null;
  workEmail: string;
  phone: string | null;
  companySize: string;
  city: string | null;
  message: string | null;
  status: InquiryStatusName;
  notes: string | null;
  createdAt: string;
  onboardingSentAt: string | null;
  onboardingExpiresAt: string | null;
  onboardingAt: string | null;
  onboarding: import("@rydo/shared").OnboardingForm | null;
  organizationId: string | null;
  formLinkActive: boolean;
}
/** Each enquiry status has its own colour: new amber, contacted blue, qualified lime, form received violet, onboarded green, rejected red. */
export const ENQUIRY_TONE = { NEW: "warning", CONTACTED: "info", COMPLETED: "lime", FORM_RECEIVED: "violet", ONBOARDED: "success", CLOSED: "danger" } as const satisfies Record<string, BadgeTone>;
/** The coloured edge of an enquiry card, in the same colour as its status. */export const ENQUIRY_EDGE = { NEW: "border-l-[#f59e0b]", CONTACTED: "border-l-[#2563eb]", COMPLETED: "border-l-lime", FORM_RECEIVED: "border-l-[#7c3aed]", ONBOARDED: "border-l-[#16a34a]", CLOSED: "border-l-[#dc2626]" } as const;

/** The status picklist. Choosing "Qualified" emails the contact the onboarding form link. */
export function StatusPicker({ e, onChanged }: { e: Enquiry; onChanged: (r: Enquiry & { formEmailed?: boolean }) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  async function change(status: InquiryStatusName) {
    if (status === e.status) return;
    if (status === "COMPLETED" && !confirm(`Mark ${e.companyName} as qualified? We email ${e.workEmail} a link to the onboarding form.`)) return;
    setBusy(true);
    setErr(undefined);
    try {
      onChanged(await api<Enquiry & { formEmailed?: boolean }>("PATCH", `/admin/platform/inquiries/${e.id}`, { status }));
    } catch (x) {
      setErr(x instanceof RequestError ? x.message : "Could not change the status.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="flex flex-col gap-1">
      <label className="sr-only" htmlFor={`st-${e.id}`}>Status of {e.companyName}</label>
      <select id={`st-${e.id}`} value={e.status} disabled={busy || e.status === "ONBOARDED"} onChange={(x) => change(x.target.value as InquiryStatusName)} onClick={(x) => x.stopPropagation()} className="h-10 rounded-xl border-[1.5px] border-line-strong bg-white px-3 text-sm font-extrabold outline-none focus:border-ink disabled:opacity-70">
        {INQUIRY_STATUSES.map((s) => <option key={s} value={s} disabled={s === "FORM_RECEIVED" || s === "ONBOARDED"}>{INQUIRY_STATUS_LABEL[s]}</option>)}
      </select>
      {err && <span className="text-xs font-semibold text-danger">{err}</span>}
    </span>
  );
}


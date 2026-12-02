"use client";

import { useState } from "react";
import type { OnboardingForm } from "@rydo/shared";
import { RequestError } from "@/lib/api";
import { Button, Input, Notice } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";

type Office = { name: string; address: string };
/** What the enquiry already told us; the form opens with it filled in. `value` = a form already sent (to edit). */
export interface OnboardingStart { companyName?: string; contactName?: string; designation?: string | null; email?: string; phone?: string | null; companySize?: string | null; city?: string | null; value?: OnboardingForm | null }

/** "51-200" → 200: a starting number for the employee count, which the company corrects. */
const SIZE_GUESS: Record<string, string> = { "1-50": "50", "51-200": "200", "201-1000": "1000", "1000+": "1000" };

const domainOf = (email?: string) => (email?.split("@")[1] ?? "").toLowerCase();

function Block({ icon, title, sub, children }: { icon: IconName; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4 rounded-[22px] border border-line bg-white p-5 shadow-soft">
      <legend className="sr-only">{title}</legend>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lime/40"><Icon name={icon} size={18} /></span>
        <span><span className="block text-lg font-extrabold">{title}</span>{sub && <span className="text-sm text-muted">{sub}</span>}</span>
      </div>
      {children}
    </fieldset>
  );
}

/**
 * Everything RYDO needs to set a company up: the company, its legal details (registration ID and year, PAN, owner),
 * contact, first admin and offices. Used by the emailed link and by RYDO staff filling it in for the company.
 */
export function OnboardingFormFields({ start, submitLabel, onSubmit }: { start: OnboardingStart; submitLabel: string; onSubmit: (f: OnboardingForm) => Promise<void> }) {
  const v = start.value;
  const [f, setF] = useState({
    name: v?.company.name ?? start.companyName ?? "",
    domains: v?.company.emailDomains.join(", ") ?? domainOf(start.email),
    employees: v ? String(v.company.employeeCount) : (start.companySize && SIZE_GUESS[start.companySize]) || "",
    legalName: v?.details.legalName ?? "",
    registrationId: v?.details.registrationId ?? "",
    registrationYear: v ? String(v.details.registrationYear) : "",
    pan: v?.details.pan ?? "",
    gstin: v?.details.gstin ?? "",
    ownerName: v?.details.ownerName ?? "",
    ownerPhone: v?.details.ownerPhone ?? "",
    registeredAddress: v?.details.registeredAddress ?? "",
    website: v?.details.website ?? "",
    contactName: v?.contact.name ?? start.contactName ?? "",
    contactDesignation: v?.contact.designation ?? start.designation ?? "",
    contactEmail: v?.contact.email ?? start.email ?? "",
    contactPhone: v?.contact.phone ?? start.phone ?? "",
    // The contact person is the usual first admin; change it if someone else will run RYDO.
    adminName: v?.admin.name ?? start.contactName ?? "",
    adminEmail: v?.admin.email ?? start.email ?? "",
  });
  const [offices, setOffices] = useState<Office[]>(v?.offices ?? [{ name: start.city ? `${start.city} office` : "", address: start.city ?? "" }]);
  const prefilled = !v && !!(start.companyName || start.contactName);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const err = (k: string) => errors[k];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setMsg(undefined);
    setBusy(true);
    try {
      await onSubmit({
        company: { name: f.name.trim(), emailDomains: f.domains.split(/[\s,;]+/).map((d) => d.trim().toLowerCase().replace(/^.*@/, "")).filter(Boolean), employeeCount: Number(f.employees) },
        details: {
          legalName: f.legalName.trim(),
          registrationId: f.registrationId.trim(),
          registrationYear: Number(f.registrationYear),
          pan: f.pan.trim(),
          gstin: f.gstin.trim() || undefined,
          ownerName: f.ownerName.trim(),
          ownerPhone: f.ownerPhone.trim(),
          registeredAddress: f.registeredAddress.trim(),
          website: f.website.trim() || undefined,
        },
        contact: { name: f.contactName.trim(), designation: f.contactDesignation.trim() || undefined, email: f.contactEmail.trim(), phone: f.contactPhone.trim() },
        admin: { name: f.adminName.trim(), email: f.adminEmail.trim() },
        offices: offices.filter((o) => o.name.trim() || o.address.trim()).map((o) => ({ name: o.name.trim(), address: o.address.trim() })),
      });
    } catch (x) {
      if (x instanceof RequestError) {
        setErrors(x.fields ?? {});
        setMsg(x.fields ? "Please fix the highlighted fields." : x.message);
      } else setMsg("That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {prefilled && (
        <p className="flex items-start gap-2.5 rounded-2xl bg-lime/30 p-4 text-sm font-semibold">
          <Icon name="sparkle" size={18} className="mt-0.5 shrink-0" />
          We filled in what you told us when you contacted RYDO. Check it, change anything that is not right, and add the rest.
        </p>
      )}
      <Block icon="building" title="Company" sub="As your employees know it.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="o-name" label="Company name" value={f.name} onChange={set("name")} error={err("company.name")} />
          <Input id="o-emp" label="Number of employees" inputMode="numeric" value={f.employees} onChange={(e) => setF({ ...f, employees: e.target.value.replace(/\D/g, "") })} error={err("company.employeeCount")} />
        </div>
        <Input id="o-domains" label="Work email domains" placeholder="acme.com, acme.in" value={f.domains} onChange={set("domains")} error={err("company.emailDomains") ?? err("company.emailDomains.0")} />
      </Block>

      <Block icon="file" title="Registered details" sub="From your company's registration papers.">
        <Input id="o-legal" label="Registered company name" placeholder="Acme Technologies Private Limited" value={f.legalName} onChange={set("legalName")} error={err("details.legalName")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="o-reg" label="Company registration ID (CIN)" placeholder="U72200KA2015PTC123456" value={f.registrationId} onChange={(e) => setF({ ...f, registrationId: e.target.value.toUpperCase() })} error={err("details.registrationId")} />
          <Input id="o-year" label="Year of registration" inputMode="numeric" maxLength={4} placeholder="2015" value={f.registrationYear} onChange={(e) => setF({ ...f, registrationYear: e.target.value.replace(/\D/g, "") })} error={err("details.registrationYear")} />
          <Input id="o-pan" label="Company PAN" placeholder="ABCDE1234F" maxLength={10} value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} error={err("details.pan")} />
          <Input id="o-gst" label="GSTIN (optional)" maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} error={err("details.gstin")} />
          <Input id="o-owner" label="Owner or director name" value={f.ownerName} onChange={set("ownerName")} error={err("details.ownerName")} />
          <Input id="o-ophone" label="Owner phone number" inputMode="tel" placeholder="+91 98765 43210" value={f.ownerPhone} onChange={set("ownerPhone")} error={err("details.ownerPhone")} />
        </div>
        <Input id="o-addr" label="Registered address" value={f.registeredAddress} onChange={set("registeredAddress")} error={err("details.registeredAddress")} />
        <Input id="o-web" label="Website (optional)" placeholder="https://acme.com" value={f.website} onChange={set("website")} error={err("details.website")} />
      </Block>

      <Block icon="phone" title="Contact person" sub="Who RYDO talks to about the plan.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="o-cname" label="Name" value={f.contactName} onChange={set("contactName")} error={err("contact.name")} />
          <Input id="o-cdes" label="Designation" value={f.contactDesignation} onChange={set("contactDesignation")} error={err("contact.designation")} />
          <Input id="o-cemail" label="Email" type="email" value={f.contactEmail} onChange={set("contactEmail")} error={err("contact.email")} />
          <Input id="o-cphone" label="Phone" inputMode="tel" value={f.contactPhone} onChange={set("contactPhone")} error={err("contact.phone")} />
        </div>
      </Block>

      <Block icon="shield" title="First company admin" sub="Signs in first, sets up teams and approves employees.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="o-aname" label="Name" value={f.adminName} onChange={set("adminName")} error={err("admin.name")} />
          <Input id="o-aemail" label="Work email" type="email" placeholder={`name@${f.domains.split(/[\s,;]+/)[0] || "company.com"}`} value={f.adminEmail} onChange={set("adminEmail")} error={err("admin.email")} />
        </div>
      </Block>

      <Block icon="locate" title="Offices" sub="Where employees travel to. RYDO pins them on the map.">
        {err("offices") && <p className="text-sm font-semibold text-danger">{err("offices")}</p>}
        {offices.map((o, i) => (
          <div key={i} className="grid items-end gap-3 rounded-2xl bg-surface p-3 sm:grid-cols-[1fr_2fr_auto]">
            <Input id={`o-off-${i}`} label="Office name" placeholder="Head office" value={o.name} onChange={(e) => setOffices(offices.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} error={err(`offices.${i}.name`)} />
            <Input id={`o-offa-${i}`} label="Address" value={o.address} onChange={(e) => setOffices(offices.map((x, j) => (j === i ? { ...x, address: e.target.value } : x)))} error={err(`offices.${i}.address`)} />
            {offices.length > 1 && <Button type="button" variant="ghost" className="h-12" onClick={() => setOffices(offices.filter((_, j) => j !== i))}>Remove</Button>}
          </div>
        ))}
        {offices.length < 20 && <Button type="button" variant="ghost" className="self-start" onClick={() => setOffices([...offices, { name: "", address: "" }])}><Icon name="plus" size={16} /> Add another office</Button>}
      </Block>

      {msg && <Notice tone="error">{msg}</Notice>}
      <Button type="submit" loading={busy} className="h-12">{submitLabel}</Button>
    </form>
  );
}

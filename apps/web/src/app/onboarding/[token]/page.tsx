"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, RequestError } from "@/lib/api";
import { Logo, Notice, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { OnboardingFormFields } from "@/components/onboarding-form";

interface Info { companyName: string; contactName: string; contactDesignation: string | null; workEmail: string; phone: string | null; companySize: string | null; city: string | null; expiresAt: string }

/** The onboarding form behind the link RYDO emails once the talks are done. One use; it expires. */
function OnboardingContent() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<Info | null>(null);
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState(false);

  useEffect(() => {
    api<Info>("GET", `/public/onboarding/${token}`).then(setInfo, (e) => setProblem(e instanceof RequestError ? e.message : "This link could not be opened."));
  }, [token]);

  return (
    <main className="min-h-screen bg-surface">
      <div className="relative overflow-hidden bg-ink px-4 pb-24 pt-8 text-white sm:px-8">
        <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-lime/15 blur-3xl" />
        <div className="relative mx-auto flex max-w-3xl flex-col gap-6">
          <Link href="/" aria-label="RYDO home" className="w-fit"><Logo light /></Link>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[3px] text-lime">Company onboarding</p>
            <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">{info ? `Set up ${info.companyName} on RYDO` : "Set up your company on RYDO"}</h1>
            <p className="mt-2 max-w-xl text-[#B8C2D6]">A few details about your company, its registration and offices, and your first admin. It takes about five minutes.</p>
          </div>
        </div>
      </div>
      <div className="relative mx-auto -mt-16 flex max-w-3xl flex-col gap-5 px-4 pb-16 sm:px-8">
        {problem ? (
          <div className="flex flex-col gap-3 rounded-[22px] bg-white p-6 shadow-soft">
            <h2 className="text-xl font-extrabold">This Link Cannot Be Used</h2>
            <Notice tone="error">{problem}</Notice>
          </div>
        ) : done ? (
          <div className="flex flex-col items-center gap-3 rounded-[22px] bg-white p-8 text-center shadow-soft">
            <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-lime"><Icon name="check" size={30} /></span>
            <h2 className="text-2xl font-extrabold">Thank You</h2>
            <p className="max-w-md text-muted">We received your details. The RYDO team will set up your company and email your first admin when it is ready.</p>
          </div>
        ) : !info ? (
          <Skeleton className="h-96" />
        ) : (
          <>
            <OnboardingFormFields
              start={{ companyName: info.companyName, contactName: info.contactName, designation: info.contactDesignation, email: info.workEmail, phone: info.phone, companySize: info.companySize, city: info.city }}
              submitLabel="Send to RYDO"
              onSubmit={async (form) => {
                await api("POST", `/public/onboarding/${token}`, form);
                setDone(true);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
            <p className="text-center text-xs text-muted">This link works until {new Date(info.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} and can be used once.</p>
          </>
        )}
      </div>
    </main>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-surface p-6"><div className="mx-auto max-w-3xl pt-24"><Skeleton className="h-96" /></div></main>}>
      <OnboardingContent />
    </Suspense>
  );
}

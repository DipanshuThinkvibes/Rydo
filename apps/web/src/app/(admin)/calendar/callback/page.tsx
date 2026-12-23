"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { CALENDAR_RETURN_KEY } from "@/components/google-calendar-card";
import { useSession } from "@/lib/session";
import { Notice, Spinner } from "@/components/ui";

/** Google sends the person back here after they allow (or refuse) access. The code goes to the RYDO API once. */
export default function CalendarCallbackPage() {
  const { org } = useSession();
  const router = useRouter();
  const [problem, setProblem] = useState<string>();
  const sent = useRef(false);

  useEffect(() => {
    if (!org || sent.current) return;
    sent.current = true;
    const finish = async () => {
      const q = new URLSearchParams(window.location.search);
      const code = q.get("code");
      const state = q.get("state");
      if (q.get("error") || !code || !state) {
        throw new Error(q.get("error") === "access_denied" ? "You did not allow access on the Google screen, so nothing was connected." : "Google did not send what RYDO needs. Please try again.");
      }
      await api("POST", "/me/calendar/connect", { code, state });
      // Connected from My week: go back there; otherwise to calendar settings.
      const back = window.sessionStorage.getItem(CALENDAR_RETURN_KEY);
      window.sessionStorage.removeItem(CALENDAR_RETURN_KEY);
      router.replace(back === "/commute" ? "/commute?calendar=connected" : "/settings/calendar?connected=1");
    };
    finish().catch((e) => setProblem(e instanceof Error && e.message ? e.message : "Google Calendar could not be connected. Please try again."));
  }, [org, router]);

  return (
    <section className="mx-auto flex w-full max-w-xl flex-col gap-4 rounded-[28px] bg-white p-6 shadow-soft">
      <h1 className="text-2xl font-extrabold">Google Calendar</h1>
      {problem ? (
        <>
          <Notice tone="error">{problem}</Notice>
          <Link href="/settings/calendar" className="w-fit font-extrabold underline">Back to calendar settings</Link>
        </>
      ) : (
        <p className="flex items-center gap-3 text-sm text-muted"><Spinner /> Connecting your calendar and adding your rides…</p>
      )}
    </section>
  );
}

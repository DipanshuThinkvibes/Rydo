"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";

/** Sends people to the page that matters for their role. */
export default function Home() {
  const { me, org, isAdmin, can, features, support } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!me) return;
    // Campus office roles must open the Campus dashboard even when an older API
    // response does not yet include organization.kind.
    if (org && !support && features.campus && can("ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE", "ACCOUNTS")) {
      router.replace("/campus");
      return;
    }
    if (org && !support && features.enterprise && can("ORG_ADMIN", "OPS_ADMIN", "HR_ADMIN")) {
      router.replace("/enterprise");
      return;
    }
    router.replace(support ? "/employees" : isAdmin ? (can("HR_ADMIN", "ORG_ADMIN") ? "/employees" : can("OPS_ADMIN") ? "/ops" : "/manage/issues") : org && features.share ? "/dashboard" : me.user.isPlatformAdmin ? "/platform/clients" : me.user.platformRole === "SUPPORT" ? "/platform/reports" : "/account");
  }, [me, org, isAdmin, can, features.share, features.campus, features.enterprise, support, router]);
  return <p className="text-muted">Loading…</p>;
}

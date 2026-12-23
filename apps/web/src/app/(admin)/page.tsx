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
    // Schools and colleges: the office opens on the Campus dashboard. Parents and bus staff use the phone apps (Phase 2).
    if (org && !support && org.organization.kind && org.organization.kind !== "COMPANY") {
      router.replace(features.campus && can("ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE") ? "/campus" : "/account");
      return;
    }
    router.replace(support ? "/employees" : isAdmin ? (can("HR_ADMIN", "ORG_ADMIN") ? "/employees" : can("OPS_ADMIN") ? "/ops" : "/manage/issues") : org && features.share ? "/dashboard" : me.user.isPlatformAdmin ? "/platform/clients" : me.user.platformRole === "SUPPORT" ? "/platform/reports" : "/account");
  }, [me, org, isAdmin, can, features.share, features.campus, support, router]);
  return <p className="text-muted">Loading…</p>;
}
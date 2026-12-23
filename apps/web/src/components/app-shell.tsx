"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { OrgRoleName } from "@rydo/shared";
import { useSession } from "@/lib/session";
import { api } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import { Avatar, Badge, Button, Logo, Spinner } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { NotificationsBell } from "@/components/notifications-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { PhotoGate } from "@/components/photo-gate";

type NavItem = { href: string; label: string; icon: IconName; /** For employee accounts (riders and drivers) only: admin accounts do not see it. */ employee?: boolean; /** Also for the RYDO Support team (safety work), not only the Super Admin. */ staff?: boolean; member?: boolean; orgOnly?: boolean; platformOnly?: boolean; exact?: boolean; roles?: OrgRoleName[]; /** RYDO Support staff only (not the Super Admin). */ supportOnly?: boolean; /** The RYDO Super Admin only. */ ownerOnly?: boolean; /** Hidden for the RYDO Super Admin. */ notOwner?: boolean; /** A small menu that opens under this item. */ children?: { href: string; label: string; icon: IconName; notOwner?: boolean; employeeOnly?: boolean }[]; /** RYDO Campus screens: schools and colleges with a valid Campus licence. */ campus?: boolean; enterprise?: boolean };
/** In a school or college only the Campus screens and the account pages show; the carpool screens are for companies. */
const INSTITUTE_PATHS = ["/account", "/settings", "/notifications"];
const groups: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/dashboard", orgOnly: true, employee: true, label: "Home", icon: "sparkle" },
      { href: "/ride", label: "Find a Ride", icon: "search", member: true, employee: true },
      { href: "/trips", label: "My Trips", icon: "ticket", member: true, employee: true },
      { href: "/commute", label: "My Week", icon: "calendar", member: true, employee: true },
      { href: "/places", label: "Saved Addresses", icon: "locate", member: true, employee: true },
      { href: "/drive", label: "Drive", icon: "wheel", member: true, employee: true },
      { href: "/vehicles", label: "Vehicles", icon: "car", member: true, employee: true, roles: ["DRIVER"] },
      { href: "/messages", label: "Messages", icon: "chat", member: true, employee: true },
    ],
  },
  {
    title: "Help & safety",
    items: [
      { href: "/issues", orgOnly: true, employee: true, label: "Report an Issue", icon: "flag" },
    ],
  },
  {
    title: "Admin",
    items: [
      { href: "/ops", label: "Rides", icon: "route", roles: ["OPS_ADMIN"] },
      { href: "/employees", label: "Employees", icon: "users", roles: ["ORG_ADMIN", "HR_ADMIN"] },
      { href: "/structure", label: "Teams & Offices", icon: "layers", roles: ["ORG_ADMIN", "HR_ADMIN"] },
      { href: "/drivers", label: "Drivers", icon: "badge", roles: ["ORG_ADMIN", "HR_ADMIN"] },
      { href: "/company/profile", label: "Company Profile", icon: "building", roles: ["ORG_ADMIN"] },
      { href: "/company", label: "Company Settings", icon: "settings", roles: ["ORG_ADMIN", "OPS_ADMIN"], exact: true },
      { href: "/reports", label: "Reports", icon: "sparkle", roles: ["ORG_ADMIN", "HR_ADMIN", "OPS_ADMIN"] },
      { href: "/manage/issues", label: "Employee Issues", icon: "flag", roles: ["ORG_ADMIN", "HR_ADMIN", "OPS_ADMIN", "SUPPORT_AGENT"] },
      { href: "/manage/feedback", label: "Feedback", icon: "star", roles: ["ORG_ADMIN", "HR_ADMIN", "OPS_ADMIN", "SUPPORT_AGENT"] },
      { href: "/manage/surveys", label: "Surveys", icon: "clipboard", roles: ["OPS_ADMIN"] },
      { href: "/manage/announcements", label: "Announcements", icon: "megaphone", roles: ["ORG_ADMIN", "HR_ADMIN"] },
      { href: "/activity", label: "Activity", icon: "clock", roles: ["ORG_ADMIN", "HR_ADMIN"] },
      { href: "/company/support", label: "RYDO Support", icon: "chat", roles: ["ORG_ADMIN"] },
    ],
  },
  {
    title: "Campus",
    items: [
      { href: "/campus", label: "Dashboard", icon: "sparkle", campus: true, exact: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE"] },
      { href: "/campus/setup", label: "Go-live setup", icon: "clipboard", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL"] },
      { href: "/campus/routes", label: "Routes & stops", icon: "route", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE"] },
      { href: "/campus/roster", label: "Duty roster", icon: "swap", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL"] },
      { href: "/campus/buses", label: "Buses", icon: "car", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL"] },
      { href: "/campus/staff", label: "Drivers & attendants", icon: "badge", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL"] },
      { href: "/campus/students", label: "Students", icon: "users", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE"] },
      { href: "/campus/parents", label: "Parent access", icon: "user", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE"] },
      { href: "/campus/settings", label: "Rules & holidays", icon: "settings", campus: true, roles: ["ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE"] },
    ],
  },
  {
    title: "Enterprise",
    items: [
      { href: "/enterprise", label: "Transport control", icon: "route", enterprise: true, exact: true, roles: ["ORG_ADMIN", "OPS_ADMIN", "HR_ADMIN"] },
    ],
  },
  {
    title: "RYDO team",
    items: [
      { href: "/platform", label: "Dashboard", icon: "sparkle", platformOnly: true, exact: true },
      { href: "/platform/clients", label: "Clients", icon: "globe", platformOnly: true },
      { href: "/platform/company-issues", label: "Company Issues", icon: "flag", platformOnly: true },
      { href: "/platform/licenses", label: "Licences", icon: "badge", platformOnly: true },
      { href: "/platform/campus", label: "Campus Institutes", icon: "route", platformOnly: true },
      { href: "/platform/billing", label: "Billing", icon: "ticket", platformOnly: true },
      { href: "/platform/inquiries", label: "Enquiries", icon: "clipboard", platformOnly: true },
      { href: "/platform/messages", label: "Client Announcements", icon: "megaphone", platformOnly: true },
      { href: "/platform/clients/new", label: "Add Client", icon: "plus", platformOnly: true, exact: true },
      { href: "/platform/activity", label: "Activity", icon: "clock", platformOnly: true },
      { href: "/platform/people", label: "People", icon: "users", supportOnly: true },
      { href: "/platform/reports", label: "Reports and Safety", icon: "flag", supportOnly: true },
    ],
  },
  {
    items: [
      {
        href: "/account",
        label: "My Account",
        icon: "user",
        children: [
          { href: "/account", label: "Edit Profile", icon: "user" },
          { href: "/settings/password", label: "Change Password", icon: "key" },
          { href: "/settings/security", label: "Security", icon: "shield" },
          { href: "/settings/safety", label: "Safety & Privacy", icon: "alert", employeeOnly: true },
          { href: "/settings/calendar", label: "Google Calendar", icon: "calendar", employeeOnly: true },
          { href: "/settings/role", label: "ROLE", icon: "car", notOwner: true },
        ],
      },
    ],
  },
];

/** Signed-in app frame: menu, header, support banner. Rendered inside a Suspense boundary by (admin)/layout.tsx. */
/** Pages for employee accounts. An admin account never opens them. */
const EMPLOYEE_PATHS = ["/dashboard", "/ride", "/trips", "/commute", "/places", "/drive", "/vehicles", "/messages", "/safety", "/issues", "/feedback", "/surveys"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { loading, me, orgs, pending, org, chooseOrg, signOut, can, isAdmin, support, endSupport, features, reload } = useSession();
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    // Visitors who open the plain address see the website; everyone else is sent to log in.
    if (!loading && !me) router.replace(path === "/" ? "/welcome" : "/sign-in");
  }, [loading, me, router, path]);

  if (loading || !me)
    return (
      <div className="flex flex-1 items-center justify-center gap-3 text-muted">
        <Spinner /> Loading…
      </div>
    );
  const leave = () => signOut().then(() => router.replace("/sign-in"));

  if (!orgs.length && !me.user.isPlatformAdmin && !me.user.platformRole) {
    return (
      <main className="flex flex-1 items-center justify-center p-4">
        <div className="max-w-md animate-rise rounded-[28px] bg-white p-8 shadow-lift">
          <Logo />
          <h1 className="mt-6 text-xl font-extrabold">{pending.length ? "Waiting for HR approval" : "No company access yet"}</h1>
          <p className="mt-2 text-sm text-muted">
            {pending.length
              ? `${pending[0].organization.name}'s HR team will approve your account soon. We'll email you; then sign in again.`
              : "Sign up with your work email, or ask your HR team to add you to RYDO."}
          </p>
          <Button variant="ghost" className="mt-6" onClick={leave}>Sign out</Button>
        </div>
      </main>
    );
  }

  // The company's RYDO Share licence: tell everyone when carpool has stopped, and admins when it is about to.
  const share = org?.organization.licenses?.find((l) => l.product === "SHARE");
  const licenseNote =
    !org || support || !share
      ? null
      : share.state !== "ACTIVE"
        ? { stopped: true, text: share.state === "SCHEDULED" ? "Your company's RYDO Share licence has not started yet, so carpool is not available." : "Your company's RYDO Share licence is not active, so carpool is paused. Ask your admin to contact RYDO." }
        : share.daysLeft !== null && share.daysLeft <= 14 && can("ORG_ADMIN", "HR_ADMIN", "OPS_ADMIN")
          ? { stopped: false, text: `Your company's RYDO Share licence ends in ${Math.max(share.daysLeft, 0)} ${share.daysLeft === 1 ? "day" : "days"}. Contact RYDO to renew it so carpool does not stop.` }
          : null;
  const owner = me.user.platformRole === "SUPER_ADMIN" || (me.user.isPlatformAdmin && !me.user.platformRole);
  const institute = !!org && (
    (!!org.organization.kind && org.organization.kind !== "COMPANY") ||
    (features.campus && can("ORG_ADMIN", "TRANSPORT_INCHARGE", "PRINCIPAL", "FRONT_OFFICE", "ACCOUNTS"))
  );
  const visible = (n: NavItem) => (n.campus ? !!org && !support && features.campus && !!n.roles && can(...n.roles) : n.enterprise ? !!org && !support && features.enterprise && !!n.roles && can(...n.roles) : institute && !INSTITUTE_PATHS.includes(n.href) ? false : n.ownerOnly ? owner : n.notOwner && owner ? false : n.supportOnly ? me.user.platformRole === "SUPPORT" : n.employee && isAdmin ? false : n.staff && me.user.platformRole ? true : n.platformOnly ? me.user.isPlatformAdmin : n.member && n.roles ? !!org && !support && features.share && can(...n.roles) : n.orgOnly ? !!org && !support : n.member ? !!org && !support && features.share : n.roles ? can(...n.roles) : true);
  const accountGroup = groups[groups.length - 1].items.find((n) => n.children);
  const roleName = isAdmin ? null : can("DRIVER") ? "Driving" : org ? "My rides" : null;
  const accountItems = (accountGroup?.children ?? [])
    .filter((c) => !(c.notOwner && owner) && !(c.employeeOnly && (!org || isAdmin)) && !(c.label === "ROLE" && !roleName))
    .map((c) => (c.label === "ROLE" ? { ...c, label: roleName!, icon: (can("DRIVER") ? "wheel" : "car") as IconName } : c));
  const personaLabel = owner ? "RYDO owner" : me.user.platformRole === "SUPPORT" ? "RYDO support" : institute && can("ORG_ADMIN") ? "School admin" : can("TRANSPORT_INCHARGE") ? "Transport in-charge" : can("PRINCIPAL") ? "Principal" : can("FRONT_OFFICE") ? "Front office" : can("ORG_ADMIN") ? "Org admin" : can("HR_ADMIN") ? "HR admin" : can("OPS_ADMIN") ? "Ops admin" : can("SUPPORT_AGENT") ? "Company support" : can("DRIVER") ? "Driver" : org ? "Rider" : "";
  const leaveSupport = () => {
    if (support) api("POST", `/admin/platform/organizations/${support.orgId}/support/end`).catch(() => undefined);
    endSupport();
    router.push(support ? `/platform/clients/${support.orgId}` : "/platform");
  };

  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <aside className="relative flex w-full flex-col gap-4 overflow-hidden bg-ink p-4 text-white md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:gap-5 md:p-5">
        <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-lime/10 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-[#2563eb]/15 blur-3xl" />
        <Link href="/" className="relative w-fit shrink-0"><Logo light /></Link>
        <nav className="no-scrollbar scroll-dark relative -mx-1 flex gap-1 overflow-x-auto px-1 md:mx-0 md:min-h-0 md:flex-1 md:flex-col md:gap-4 md:overflow-y-auto md:overflow-x-hidden md:px-0 md:pr-1" aria-label="Main">
          {groups.map((g, i) => {
            const items = g.items.filter(visible).filter((n) => !n.children);
            if (!items.length) return null;
            return (
              <div key={i} className="flex gap-1 md:flex-col">
                {g.title && <span className="hidden px-3 pb-1 text-[11px] font-extrabold uppercase tracking-[2px] text-[#8F9BB3] md:block">{g.title}</span>}
                {items.map((n) => {
                  if (n.children) return null;
                  const active = path === n.href || (!n.exact && path.startsWith(n.href + "/"));
                  return (
                    <Link
                      key={n.href}
                      href={n.href}
                      aria-current={active ? "page" : undefined}
                      className={`group flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition-all ${active ? "bg-lime text-ink shadow-[0_6px_16px_rgba(140,190,40,.3)]" : "text-[#B8C2D6] hover:bg-white/5 hover:text-white"}`}
                    >
                      <Icon name={n.icon} size={18} className={active ? "" : "transition-transform group-hover:scale-110"} />
                      {n.label}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between gap-3 border-b border-line/80 bg-white/80 px-4 backdrop-blur-xl sm:px-6">
          {support ? (
            <span className="flex min-w-0 items-center gap-2 text-sm font-extrabold">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warning-bg text-warning"><Icon name="shield" size={16} /></span>
              <span className="truncate">{support.orgName}</span>
              <Badge tone="warning">support view · read-only</Badge>
            </span>
          ) : orgs.length > 1 ? (
            <label className="flex items-center gap-2 text-sm font-bold">
              <Icon name="building" size={18} className="text-muted" />
              <span className="sr-only">Company</span>
              <select className="h-10 rounded-xl border border-line-strong bg-white px-3 font-bold" value={org?.organization.id} onChange={(e) => chooseOrg(e.target.value)}>
                {orgs.map((m) => (
                  <option key={m.organization.id} value={m.organization.id}>{m.organization.name}</option>
                ))}
              </select>
            </label>
          ) : (
            <span className="flex items-center gap-2 text-sm font-extrabold">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-2"><Icon name="building" size={16} /></span>
              {org?.organization.name ?? (me.user.platformRole === "SUPPORT" ? "RYDO Support" : "RYDO platform")}
            </span>
          )}
          <span className="flex items-center gap-2 text-sm">
            {support && (
              <Button variant="ghost" className="h-9" onClick={leaveSupport}>
                End support
              </Button>
            )}
            <ThemeToggle className="h-9 w-9" />
            {(org || me.user.platformRole) && !support && <NotificationsBell />}
            <ProfileMenu name={me.user.name ?? me.user.email} email={me.user.email} persona={personaLabel} company={org?.organization.name ?? null} items={accountItems} path={path} hasPhoto={me.user.hasPhoto !== false} verified={me.user.emailVerified} onSignOut={leave} />
          </span>
        </header>
        {support && (
          <div className="flex flex-wrap items-center gap-2 border-b border-warning/20 bg-warning-bg px-4 py-2 text-xs font-bold text-warning sm:px-6">
            <Icon name="shield" size={14} />
            You are viewing {support.orgName} as RYDO support. Nothing can be changed here. Access ends at {fmtTime(support.expiresAt)} and is logged.
          </div>
        )}
        {licenseNote && (
          <div role="status" className={`flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs font-bold sm:px-6 ${licenseNote.stopped ? "border-danger/20 bg-[#fee2e2] text-danger" : "border-warning/20 bg-warning-bg text-warning"}`}>
            <Icon name="alert" size={14} />
            {licenseNote.text}
          </div>
        )}
        <main id="main" tabIndex={-1} className="flex-1 p-4 outline-none sm:p-6">{me.user.hasPhoto === false && !support && !me.user.platformRole ? <PhotoGate name={me.user.name ?? ""} onDone={() => void reload()} onSignOut={leave} /> : isAdmin && EMPLOYEE_PATHS.some((p) => path === p || path.startsWith(p + "/")) ? <AdminAccountNotice home={can("HR_ADMIN", "ORG_ADMIN") ? "/employees" : "/ops"} onSignOut={leave} /> : children}</main>
      </div>
    </div>
  );
}

/** Shown instead of a rider or driver page when an admin account opens it. */
function AdminAccountNotice({ home, onSignOut }: { home: string; onSignOut: () => void }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-[28px] bg-white p-8 text-center shadow-soft">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-lime/50"><Icon name="shield" size={26} /></span>
      <h1 className="text-2xl font-extrabold">This Is an Admin Account</h1>
      <p className="text-muted">Admin accounts run the company, so they do not find, request or offer rides. For that, sign in with your <b className="text-ink">employee account</b>, which is a separate account with its own email.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href={home} className="inline-flex h-11 items-center rounded-2xl bg-ink px-5 text-sm font-extrabold text-white hover:bg-ink-2">Go to my admin tools</Link>
        <button type="button" onClick={onSignOut} className="inline-flex h-11 items-center rounded-2xl bg-surface-2 px-5 text-sm font-extrabold hover:bg-line-strong">Sign out and switch account</button>
      </div>
    </div>
  );
}

/** The avatar at the top right opens your account menu (profile, password, security…) and Sign out, like a ride app. */
function ProfileMenu({ name, email, persona, company, items, path, hasPhoto, verified, onSignOut }: { name: string; email: string; persona: string; company: string | null; items: { href: string; label: string; icon: IconName }[]; path: string; hasPhoto: boolean; verified?: boolean; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hasPhoto) api<{ photoUrl: string | null }>("GET", "/me/photo").then((r) => setPhoto(r.photoUrl), () => undefined);
  }, [hasPhoto]);
  // Close on a click outside, on Escape, and when the page changes.
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);
  const [lastPath, setLastPath] = useState(path);
  if (lastPath !== path) {
    setLastPath(path);
    setOpen(false);
  }

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Your account" className={`flex items-center gap-2 rounded-full p-0.5 pr-2 transition-all hover:bg-surface-2 ${open ? "bg-surface-2 ring-2 ring-lime" : ""}`}>
        <Avatar name={name} tone="lime" size={36} photoUrl={photo} verified={verified} />
        <Icon name="chevronDown" size={16} className={`hidden text-muted transition-transform sm:block ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-50 w-[300px] animate-rise overflow-hidden rounded-[24px] bg-white shadow-lift ring-1 ring-line">
          <div className="relative flex items-center gap-3 overflow-hidden bg-ink p-4 text-white">
            <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-lime/20 blur-2xl" />
            <Avatar name={name} tone="lime" size={52} photoUrl={photo} verified={verified} />
            <span className="relative min-w-0 flex-1">
              <span className="block truncate text-base font-extrabold">{name}</span>
              <span className="block truncate text-xs text-[#B8C2D6]">{email}</span>
              {persona && <span className="mt-1 inline-flex rounded-full bg-lime px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-ink">{persona}{company ? ` · ${company}` : ""}</span>}
            </span>
          </div>
          <ul className="flex flex-col p-2">
            {items.map((c) => {
              const active = path === c.href;
              return (
                <li key={c.href}>
                  <Link role="menuitem" href={c.href} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-bold transition-colors ${active ? "bg-lime/40" : "hover:bg-surface"}`}>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-2"><Icon name={c.icon} size={17} /></span>
                    <span className="flex-1">{c.label}</span>
                    <Icon name="arrowRight" size={15} className="text-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-line p-2">
            <button type="button" role="menuitem" onClick={onSignOut} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-bold text-danger transition-colors hover:bg-[#fee2e2]">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#fee2e2]"><Icon name="logout" size={17} /></span>
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

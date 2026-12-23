"use client";

import { useCallback, useEffect, useState } from "react";
import { ID_PROOFS, type IdType } from "@/lib/validators";
import Link from "next/link";
import { IMPORT_ROLES_FOR, ROLE_LABELS, type OrgRoleName } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { JOIN_METHOD_LABEL, type JoinMethod } from "@rydo/shared";
import { Badge, Button, Notice, PageHeader, Segmented } from "@/components/ui";
import { InviteLinks } from "@/components/invite-links";
import { EmployeeImport } from "@/components/employee-import";
import { DetailsStep } from "@/components/employee-details-form";
import type { CompanyInfo, EmployeeDetails } from "@/lib/signup-api";
import { Icon } from "@/components/icons";

interface Member {
  id: string;
  name: string;
  email: string;
  department: string | null;
  departmentId: string | null;
  status: "PENDING" | "ACTIVE" | "REJECTED" | "SUSPENDED" | "LEFT";
  roles: OrgRoleName[];
  /** How the account was created: own sign-up, invite link or added by an admin. */
  joinedVia?: JoinMethod;
  /** What the person wrote when they signed up (waiting employees). */
  registration: { employeeId: string | null; designation: string | null; department: string | null; office: string | null; phone: string | null; idType: string | null; idLast4: string | null; managerName: string | null; managerEmail: string | null; submittedAt: string } | null;
}
interface Department {
  id: string;
  name: string;
}

const filters = [
  { key: "PENDING", label: "Waiting for approval" },
  { key: "ACTIVE", label: "Active" },
  { key: "SUSPENDED", label: "Suspended" },
  { key: "", label: "Everyone" },
] as const;

const roleLabel: Record<OrgRoleName, string> = ROLE_LABELS;

export default function EmployeesPage() {
  const { org, me, can } = useSession();
  const [filter, setFilter] = useState<(typeof filters)[number]["key"]>("PENDING");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Member[] | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [error, setError] = useState<string>();
  const [busyId, setBusyId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string>();

  const fetchRows = useCallback(() => {
    const qs = new URLSearchParams();
    if (filter) qs.set("status", filter);
    if (search) qs.set("q", search);
    return api<Member[]>("GET", `/admin/members?${qs}`);
  }, [filter, search]);
  const show = useCallback((data: Member[]) => {
    setRows(data);
    setError(undefined);
  }, []);
  const failed = useCallback((e: unknown) => setError(e instanceof RequestError ? e.message : "Could not load employees."), []);
  const load = useCallback(() => fetchRows().then(show, failed), [fetchRows, show, failed]);

  useEffect(() => {
    if (org) fetchRows().then(show, failed);
  }, [org, fetchRows, show, failed]);
  useEffect(() => {
    if (org) api<Department[]>("GET", "/admin/departments").then(setDepartments).catch(() => setDepartments([]));
  }, [org]);

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusyId(id);
    setError(undefined);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "That didn't work. Try again.");
    } finally {
      setBusyId(undefined);
    }
  }

  if (!org) return <p className="text-muted">Choose a company to see its employees.</p>;

  return (
    <section className="flex w-full flex-col gap-5">
      <PageHeader title="Employees" sub="New sign-ups wait here until HR approves them. Or invite people with a link and their account is ready at once. Approved people can book and offer rides." />
      {can("ORG_ADMIN", "HR_ADMIN") && <SupportOwner reloadKey={rows} adding={adding} onAdd={() => { setAdded(undefined); setAdding(true); }} />}
      {added && <Notice tone="ok" onClose={() => setAdded(undefined)}>{added}</Notice>}
      {adding && (
        <AddSupportPerson
          departments={departments}
          onCancel={() => setAdding(false)}
          onDone={(name, email) => {
            setAdding(false);
            setAdded(`${name} is now on your support team. We emailed ${email} how to sign in.`);
            void load();
          }}
        />
      )}
      {can("ORG_ADMIN", "HR_ADMIN") && <InviteLinks onChanged={() => void load()} />}
      {can("ORG_ADMIN", "HR_ADMIN") && (
        <EmployeeImport
          endpoint="/admin/members/import"
          domain={me?.user.email.split("@")[1] ?? "company.com"}
          roles={can("ORG_ADMIN") ? IMPORT_ROLES_FOR.ORG_ADMIN : IMPORT_ROLES_FOR.HR_ADMIN}
          onDone={() => void load()}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Show" value={filter} onChange={setFilter} options={filters.map((f) => ({ value: f.key, label: f.label }))} />
        <form
          role="search"
          className="flex flex-[1_1_220px] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(query.trim());
          }}
        >
          <label htmlFor="q" className="sr-only">Search by name or email</label>
          <input id="q" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email" className="h-11 min-w-0 flex-1 rounded-2xl border-[1.5px] border-line-strong bg-white px-4 text-sm font-semibold outline-none focus:border-ink" />
          <Button type="submit" variant="ghost">Search</Button>
        </form>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {rows === null ? (
        <div className="flex flex-col gap-3"><div className="h-20 animate-pulse rounded-[22px] bg-surface-2" /><div className="h-20 animate-pulse rounded-[22px] bg-surface-2" /></div>
      ) : rows.length === 0 ? (
        <div className="rounded-[24px] bg-gradient-to-b from-white to-surface p-10 text-center font-bold text-muted ring-1 ring-line/70">
          {filter === "PENDING" && !search ? "No one is waiting. New sign-ups will appear here." : "No employees match."}
        </div>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {rows.map((m) => {
            const busy = busyId === m.id;
            return (
              <li key={m.id} className="rounded-[22px] bg-white shadow-soft ring-1 ring-line/70 transition-all hover:-translate-y-0.5 hover:shadow-lift">
                <div className="flex flex-wrap items-center gap-4 p-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-ink font-extrabold text-lime">
                    {m.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    {m.status === "PENDING" ? <span className="font-extrabold">{m.name}</span> : <Link href={`/employees/${m.id}`} className="font-extrabold hover:underline">{m.name}</Link>}
                    <span className="truncate text-sm text-muted">
                      {m.email}
                      {m.department ? ` · ${m.department}` : ""} · {m.roles.map((r) => roleLabel[r]).join(", ")}
                      {m.joinedVia ? ` · ${JOIN_METHOD_LABEL[m.joinedVia]}` : ""}
                    </span>
                  </span>
                  {m.status === "PENDING" ? (
                    <span className="flex gap-2">
                      <Button variant="ghost" disabled={busy} onClick={() => act(m.id, () => api("POST", `/admin/members/${m.id}/reject`))}>Reject</Button>
                      <Button disabled={busy} onClick={() => act(m.id, () => api("POST", `/admin/members/${m.id}/approve`))}>Approve</Button>
                    </span>
                  ) : (
                    <>
                      <Badge tone={m.status === "ACTIVE" ? "success" : m.status === "SUSPENDED" ? "warning" : "neutral"}>{m.status.toLowerCase()}</Badge>
                      <Link href={`/employees/${m.id}`} className="inline-flex h-11 items-center gap-1.5 rounded-2xl border-[1.5px] border-line-strong px-4 text-sm font-extrabold hover:border-ink">
                        Open <Icon name="arrowRight" size={14} />
                      </Link>
                    </>
                  )}
                </div>
                {m.status === "PENDING" && m.registration && (
                  <dl className="grid gap-x-6 gap-y-2 border-t border-line bg-surface px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-3" aria-label={`Sign-up details of ${m.name}`}>
                    <div><dt className="text-xs font-bold uppercase tracking-wider text-muted">Employee ID</dt><dd className="font-bold">{m.registration.employeeId}</dd></div>
                    <div><dt className="text-xs font-bold uppercase tracking-wider text-muted">Job title</dt><dd className="font-bold">{m.registration.designation}</dd></div>
                    <div><dt className="text-xs font-bold uppercase tracking-wider text-muted">Department</dt><dd className="font-bold">{m.registration.department}</dd></div>
                    <div><dt className="text-xs font-bold uppercase tracking-wider text-muted">Office</dt><dd className="font-bold">{m.registration.office}</dd></div>
                    <div><dt className="text-xs font-bold uppercase tracking-wider text-muted">Reporting manager</dt><dd className="font-bold">{m.registration.managerName} <span className="font-normal text-muted">({m.registration.managerEmail})</span></dd></div>
                    <div><dt className="text-xs font-bold uppercase tracking-wider text-muted">Phone · ID proof</dt><dd className="font-bold">+91 {m.registration.phone} · {ID_PROOFS[m.registration.idType as IdType]?.label ?? m.registration.idType} ending {m.registration.idLast4}</dd></div>
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Who handles the company's support now: the people with the Support role, or HR while there is nobody. */
function SupportOwner({ reloadKey, adding, onAdd }: { reloadKey: unknown; adding: boolean; onAdd: () => void }) {
  const [who, setWho] = useState<{ by: string | null; people: { membershipId: string; name: string }[] } | null>(null);
  useEffect(() => {
    api<{ by: string | null; people: { membershipId: string; name: string }[] }>("GET", "/admin/members/support").then(setWho, () => setWho(null));
  }, [reloadKey]);
  if (!who) return null;
  const team = who.by === "SUPPORT_AGENT";
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-[20px] p-4 ${team ? "bg-[#FFEDD5]/60" : "bg-surface"}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#9A3412] shadow-soft"><Icon name="chat" size={18} /></span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-extrabold">{team ? "Your support team handles issues and safety reports" : "HR handles support for now"}</span>
        <span className="text-muted">{team ? who.people.map((p) => p.name).join(", ") : "Add a support person, and issues, safety reports and feedback go to them instead."}</span>
      </span>
      {team && <Badge tone="warning">{who.people.length} {who.people.length === 1 ? "person" : "people"}</Badge>}
      {!adding && (
        <Button variant="soft" onClick={onAdd}>
          <Icon name="plus" size={16} /> Add support person
        </Button>
      )}
    </div>
  );
}

const blankDetails: EmployeeDetails = { fullName: "", workEmail: "", phone: "", idType: "AADHAAR", idNumber: "", employeeId: "", managerName: "", managerEmail: "", department: "", designation: "", office: "" };

/** HR adds a new person straight onto the support team, with the same details an employee gives when they join. */
function AddSupportPerson({ departments, onCancel, onDone }: { departments: Department[]; onCancel: () => void; onDone: (name: string, email: string) => void }) {
  const [base, setBase] = useState<{ name: string; domains: string[]; offices: string[] } | null>(null);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    Promise.all([api<{ name: string; emailDomains: string[] }>("GET", "/admin/org"), api<{ name: string }[]>("GET", "/admin/offices")]).then(
      ([o, offices]) => setBase({ name: o.name, domains: o.emailDomains, offices: [...new Set(offices.map((x) => x.name))] }),
      (e) => setProblem(e instanceof RequestError ? e.message : "Could not open the form."),
    );
  }, []);
  const company: CompanyInfo | null = base ? { id: "", name: base.name, domains: base.domains, departments: [...new Set(departments.map((d) => d.name))], offices: base.offices } : null;

  async function add(d: EmployeeDetails) {
    await api("POST", "/admin/members/support", {
      fullName: d.fullName,
      email: d.workEmail,
      phone: d.phone,
      idType: d.idType,
      idLast4: d.idNumber.slice(-4),
      employeeId: d.employeeId,
      designation: d.designation,
      department: d.department,
      office: d.office,
      managerName: d.managerName,
      managerEmail: d.managerEmail,
    });
    onDone(d.fullName, d.workEmail);
  }

  return (
    <div className="flex animate-rise flex-col gap-4 rounded-[24px] bg-white p-5 shadow-soft sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-full bg-[#FFEDD5] px-3 py-1 text-xs font-extrabold text-[#9A3412]">Support role · active at once</span>
        <button type="button" aria-label="Close" onClick={onCancel} className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-ink"><Icon name="x" size={18} /></button>
      </div>
      {problem ? (
        <Notice tone="error">{problem}</Notice>
      ) : !company ? (
        <div className="h-72 animate-pulse rounded-2xl bg-surface-2" />
      ) : (
        <>
          <DetailsStep company={company} initial={blankDetails} onSubmit={add} onBack={undefined} viaGoogle={false} byAdmin heading="Add a support person" submitLabel="Add to support team" />
          <p className="text-sm text-muted">They get the Support role only: they handle issues, safety reports and feedback, and cannot ride or drive with this account. We email them how to sign in with their work email; no password is set here.</p>
        </>
      )}
    </div>
  );
}

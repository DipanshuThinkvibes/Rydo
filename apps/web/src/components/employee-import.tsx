"use client";

import { useRef, useState } from "react";
import { IMPORT_MAX_ROWS, type ImportResult, type ImportRow, type ImportRowResult } from "@rydo/shared";
import { api, RequestError } from "@/lib/api";
import { employeeTemplate, readEmployeeFile, readEmployeeTable } from "@/lib/csv";
import { readXlsx } from "@/lib/xlsx";
import { Badge, Button, Card, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";

const STATUS = {
  READY: { tone: "success", label: "Ready" },
  ADDED: { tone: "success", label: "Added" },
  SKIPPED: { tone: "neutral", label: "Skipped" },
  ERROR: { tone: "warning", label: "Needs a fix" },
} as const;

/**
 * Add many employees at once from an Excel (.xlsx) or CSV file. The file is read in the browser, RYDO checks every row
 * and shows what will happen, and only then are the accounts made. Used by HR (Employees) and RYDO (a client's page).
 */
export function EmployeeImport({ endpoint, domain, roles, platform = false, onDone }: {
  /** The API path that checks and imports. */
  endpoint: string;
  /** The company's email domain, for the template's examples. */
  domain: string;
  /** The role words this person may use in the file. */
  roles: readonly string[];
  /** RYDO's side: may create teams that the company does not have yet. */
  platform?: boolean;
  onDone?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<{ name: string; sheet?: string; rows: ImportRow[]; lines: number[]; unknown: string[] } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [createTeams, setCreateTeams] = useState(false);
  const [busy, setBusy] = useState<"check" | "import">();
  const [error, setError] = useState<string>();
  const [showReady, setShowReady] = useState(false);

  async function check(rows: ImportRow[], teams: boolean) {
    setBusy("check");
    setError(undefined);
    try {
      setResult(await api<ImportResult>("POST", endpoint, { rows, dryRun: true, createTeams: teams }));
    } catch (e) {
      setResult(null);
      setError(e instanceof RequestError ? e.message : "Could not check the file. Try again.");
    } finally {
      setBusy(undefined);
    }
  }

  async function pick(f: File | undefined) {
    if (!f) return;
    setResult(null);
    setFile(null);
    setError(undefined);
    const excel = /\.xlsx$/i.test(f.name);
    if (!excel && !/\.(csv|txt)$/i.test(f.name)) {
      setError(/\.xls$/i.test(f.name) ? 'This is an old Excel file (.xls). In Excel choose File, Save as, then "Excel Workbook (.xlsx)" or "CSV UTF-8", and upload that.' : "Please choose an Excel (.xlsx) or CSV file.");
      return;
    }
    try {
      // An Excel file: read the "Employees" sheet if there is one, otherwise the first sheet.
      const sheet = excel ? await readXlsx(await f.arrayBuffer(), "Employees") : null;
      const read = sheet ? { ...readEmployeeTable(sheet.rows), sheet: sheet.sheet } : readEmployeeFile(await f.text());
      if (read.rows.length > IMPORT_MAX_ROWS) throw new Error(`The file has ${read.rows.length} people. Split it into files of ${IMPORT_MAX_ROWS} at most.`);
      setFile({ name: f.name, ...read });
      await check(read.rows, createTeams);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not read the file. Save it again in Excel and try once more.");
    }
  }

  async function run() {
    if (!file) return;
    setBusy("import");
    setError(undefined);
    try {
      setResult(await api<ImportResult>("POST", endpoint, { rows: file.rows, dryRun: false, createTeams }));
      onDone?.();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "The import did not go through. Nothing was added. Try again.");
    } finally {
      setBusy(undefined);
    }
  }

  function template() {
    const url = URL.createObjectURL(new Blob([employeeTemplate(domain, roles)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "rydo-employees-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function reset() {
    setFile(null);
    setResult(null);
    setError(undefined);
    setShowReady(false);
    if (input.current) input.current.value = "";
  }

  const line = (r: ImportRowResult) => file?.lines[r.line - 2] ?? r.line;
  const done = result && !result.dryRun;
  const problems = result?.rows.filter((r) => r.status === "ERROR" || r.status === "SKIPPED") ?? [];
  const good = result?.rows.filter((r) => r.status === "READY" || r.status === "ADDED") ?? [];
  const over = result && result.dryRun && result.seats.limit != null && result.seats.active + result.counts.ready > result.seats.limit;

  const intro = (
    <p className="text-sm text-muted">
      Fill the template in Excel and upload it (Excel .xlsx or CSV). RYDO checks every row before anything is added. Each person gets an email and signs in with their work email; there are no passwords in the file.
    </p>
  );
  const body = (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={template}>Download template</Button>
        <input ref={input} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" id={`import-${endpoint}`} onChange={(e) => void pick(e.target.files?.[0])} />
        <label htmlFor={`import-${endpoint}`} className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-ink px-5 text-sm font-extrabold text-white transition-transform hover:-translate-y-0.5">
          <Icon name="file" size={16} /> {file ? "Choose another file" : "Choose Excel or CSV file"}
        </label>
        {file && <span className="text-sm font-semibold text-muted">{file.name}{file.sheet ? ` (sheet "${file.sheet}")` : ""} · {file.rows.length} {file.rows.length === 1 ? "person" : "people"}</span>}
      </div>
      <p className="text-xs text-muted">
        Columns: Name and Work email are needed; Employee ID, Team, Designation, Office, Phone, Manager name, Manager email and Role are optional. Role can be {roles.join(", ")} (empty means employee).
      </p>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#0B1426]" checked={createTeams} disabled={!!busy || !!done} onChange={(e) => { setCreateTeams(e.target.checked); if (file) void check(file.rows, e.target.checked); }} />
        <span><b>Create missing teams.</b> Teams named in the file that this company does not have yet are added (only for people who are added).</span>
      </label>
      {file && file.unknown.length > 0 && <p className="text-xs font-semibold text-muted">Not used: {file.unknown.map((u) => `"${u}"`).join(", ")} (RYDO does not know these columns).</p>}
      {error && <Notice tone="error" onClose={() => setError(undefined)}>{error}</Notice>}
      {busy === "check" && <p className="text-sm font-semibold text-muted">Checking the file…</p>}

      {result && (
        <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
          {done ? (
            <Notice tone="ok">
              Added {result.counts.added} {result.counts.added === 1 ? "person" : "people"}. Each one got an email to sign in.
              {result.newTeams.length > 0 && ` New teams: ${result.newTeams.join(", ")}.`}
              {problems.length > 0 && ` ${problems.length} ${problems.length === 1 ? "row was" : "rows were"} not added (see below).`}
            </Notice>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
              <Badge tone="success" dot>{result.counts.ready} ready</Badge>
              {result.counts.skipped > 0 && <Badge tone="neutral">{result.counts.skipped} already on RYDO</Badge>}
              {result.counts.errors > 0 && <Badge tone="warning" dot>{result.counts.errors} need a fix</Badge>}
              {result.newTeams.length > 0 && <Badge tone="lime">New teams: {result.newTeams.join(", ")}</Badge>}
              {result.seats.limit != null && <span className="text-xs text-muted">Seats: {result.seats.active} of {result.seats.limit} used</span>}
            </div>
          )}
          {!done && result.missingTeams.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-lime/40 p-4 ring-1 ring-lime">
              <Icon name="layers" size={20} />
              <p className="min-w-0 flex-[1_1_260px] text-sm">
                <b>{result.missingTeams.length} {result.missingTeams.length === 1 ? "team" : "teams"} in this file {result.missingTeams.length === 1 ? "doesn't" : "don't"} exist yet:</b> {result.missingTeams.join(", ")}.{" "}
                {result.missingTeams.length === 1
                  ? "Create it and the people in it can be added; the team is made when you add the people."
                  : "Create them and the people in them can be added; the teams are made when you add the people."}
              </p>
              {file && (
                <Button className="shrink-0" loading={busy === "check"} disabled={!!busy} onClick={() => { setCreateTeams(true); void check(file.rows, true); }}>
                  Create {result.missingTeams.length === 1 ? "the team" : `${result.missingTeams.length} teams`}
                </Button>
              )}
            </div>
          )}
          {over && <Notice tone="error">This would go past the plan&apos;s {result.seats.limit} seats ({result.seats.limit! - result.seats.active} left). Remove some rows, or ask RYDO for more seats.</Notice>}

          {problems.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-extrabold">{done ? "Not added" : "Will not be added"}{result.counts.errors > 0 && !done ? ": fix these in the file and upload it again, or import the rest now" : ""}</p>
              <ul className="flex max-h-72 flex-col divide-y divide-line overflow-y-auto rounded-xl bg-white ring-1 ring-line/70">
                {problems.map((r) => (
                  <li key={r.line} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="w-14 shrink-0 font-bold text-muted">Line {line(r)}</span>
                    <span className="min-w-0 flex-[1_1_180px] font-bold">{r.name || "(no name)"} <span className="font-normal text-muted">{r.email}</span></span>
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                    <span className="basis-full pl-[4.25rem] text-xs text-muted">{r.problems.join(" ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {good.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <button type="button" onClick={() => setShowReady(!showReady)} aria-expanded={showReady} className="w-fit text-sm font-extrabold underline">
                {showReady ? "Hide" : "Show"} {done ? "people added" : "people ready"} ({good.length})
              </button>
              {showReady && (
                <ul className="flex max-h-72 flex-col divide-y divide-line overflow-y-auto rounded-xl bg-white ring-1 ring-line/70">
                  {good.map((r) => (
                    <li key={r.line} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                      <span className="w-14 shrink-0 font-bold text-muted">Line {line(r)}</span>
                      <span className="min-w-0 flex-[1_1_180px] font-bold">{r.name} <span className="font-normal text-muted">{r.email}</span></span>
                      <span className="text-xs font-semibold text-muted">{r.team ?? "No team"} · {r.role}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {!done && (
              <Button onClick={run} loading={busy === "import"} disabled={!!busy || result.counts.ready === 0 || !!over}>
                Add {result.counts.ready} {result.counts.ready === 1 ? "person" : "people"}
              </Button>
            )}
            <Button variant="ghost" onClick={reset} disabled={!!busy}>{done ? "Import another file" : "Cancel"}</Button>
          </div>
        </div>
      )}
    </div>
  );

  if (platform)
    return (
      <Card title="Import Employees" sub="Add this client's staff list from an Excel or CSV file, for example while onboarding." icon="users" tone="lime" className="flex flex-col gap-3">
        {intro}
        {body}
      </Card>
    );
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-2"><Icon name="file" size={19} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-extrabold">Import Employees from a File</h2>
          {intro}
        </div>
        {!open && <Button onClick={() => setOpen(true)}>Import</Button>}
      </div>
      {open && body}
    </Card>
  );
}

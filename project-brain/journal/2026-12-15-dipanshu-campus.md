# 2026-12-15 · Dipanshu · RYDO Campus, Phase 1 "Set up the institute"

Branch `campus`, from `anjali/rydo-dev`. Source: RYDO_prototype_spec (Share, Enterprise and Campus, 9 Dec) and the Campus developer handoff (HANDOFF.md).

## Built
- **Database** (`20261215100000_campus_setup`): `organizations.kind` (COMPANY / SCHOOL / COLLEGE) and `campus_settings`; `licenses.seat_limit` and `vehicle_limit`; OrgRole + TRANSPORT_INCHARGE, PRINCIPAL, FRONT_OFFICE, ACCOUNTS, BUS_DRIVER, ATTENDANT, PARENT, STUDENT; tables `campus_buses`, `campus_staff`, `campus_routes`, `campus_route_stops`, `students`, `guardian_links`, `pickup_persons`, `campus_holidays`. Existing clients that hold only Campus become SCHOOL.
- **Shared** (`packages/shared/src/campus.ts`): kinds and the product rule (`productAllowed`), Campus settings, bus / staff / route / stop / student / import / parent / pickup / holiday schemas; `CAMPUS_ROLES`, `ROLE_LABELS`; new error codes.
- **API** (`services/api/src/campus`, all under `/admin/campus`, `@OrgScoped` + `RequireFeature('campus')`):
  - setup checklist worked out from data, go-live (only when every step is done), dashboard (alerts, counts, routes, 30-day to-do), settings, holidays
  - buses (papers with expiry, workshop, licence bus limit), drivers and attendants (police check, licence, leave, has-left; an email gives a BUS_DRIVER / ATTENDANT sign-in)
  - routes and stops (morning order, reorder, afternoon = reverse, stop with students can't go), crew per route with every block from W-05
  - students (seat limit from the licence, bus seats per route, stop transport, CSV import with preview), parent invites / approve / remove (signs out at once), pickup persons
  - owner console: a company can't hold Campus, a school or college only Campus (`PRODUCT_NOT_ALLOWED`); onboarding wizard takes `kind`; licences carry student and bus limits; `/me` returns the client kind
- **Web**: Campus menu group and 8 screens under `/campus` (dashboard, go-live setup, routes & stops with crew, buses, drivers & attendants, students with import and parents and pickups, parent access, rules & holidays). In a school or college the carpool menu is hidden and the office lands on `/campus`. Owner console: "Kind of client" in Add a client; student and bus limits on the Campus licence.
- **Tests**: `services/api/test/campus.e2e-spec.ts` (kind rule, roles, limits, crew blocks, import, parent removal, go-live, institute wall).

## Not run here
No package installs were possible in this session, so `npm test`, `tsc` and `eslint` were **not run**. `packages/shared` type-checks; the rule functions were checked with a small script; every changed file parses. Run the full checks before a PR.

## Left for Phase 2
Driver, attendant and parent apps; trips (ride per route per leg per day, skipping holidays), GPS, boarding marks, handover codes, incidents; parent app checks `goLiveAt`, link status and `transport`.

## Later the same day: Campus in the RYDO owner console
- Prototype R-01 / R-02: web `/platform/campus` (Campus institutes: every school and college, licence state, end date, counts only) and `/platform/campus/[id]` (licence on, pause, resume, revoke, end date, student and bus limits, add-ons, support views). "Add an institute" opens the client wizard with School chosen (`?kind=SCHOOL`).
- API `admin/platform/campus`: `GET institutes`, `GET institutes/:id`, `PUT institutes/:id/add-ons` (Super Admin only). Licences have `add_ons` (migration `20261215110000_license_add_ons`; Campus: FEES, SMS, RFID). The owner summary's "clients without Share" now counts companies only.
- Seed: `prisma/seed.ts` (seedCampus) adds Greenfield Public School (3 office logins, 3 buses, 6 staff, 2 routes with 7 stops, 10 students, 9 parents, holidays).
- Not built from R-02: the institute approving RYDO support access (today RYDO opens a time-boxed, logged read-only view, as for companies).
- Still not run: tests, tsc, eslint.

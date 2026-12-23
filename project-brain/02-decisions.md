# Decision log (append-only)

Format: date - decision - why - rejected alternatives.

## 2026-10-29 - Create the project brain before any code
- **Decision:** Initialize `project-brain/` and git at the very start of the project.
- **Why:** Keeps context persistent across sessions from day one.
- **Rejected:** Creating it inside `Pictures\Screenshots` (not a project folder).

## 2026-10-29 - Project lives in Downloads\RYDO Project
- **Decision:** Owner named `C:\Users\Karan Jain\Downloads\RYDO Project` as the project folder; brain, CLAUDE.md and git moved there from the placeholder `Projects\new-project` (deleted). Obsidian junction renamed to `BrainVault\RYDO`.
- **Why:** Owner's choice; keeps docs and brain together.

## 2026-10-29 - Master prompt supersedes earlier Rydo docs for scope
- **Decision:** Scope = multi-tenant SaaS with Share, Enterprise and Campus modules, mobile + web from day one (per RYDO_Master_Product_Architecture_Prompt.md).
- **Why:** It is the latest and most complete brief from the owner.
- **Rejected:** Earlier docs' single-company, web-first carpool app.

## PENDING owner approval (proposed 2026-10-29, not yet decided)
- Stack A (RN+Expo, Next.js, NestJS, Supabase Postgres+PostGIS, Prisma) over B (Supabase-only) and C (Flutter+FastAPI).
- MVP = platform core + RYDO Share in one enterprise tenant; Enterprise and Campus after.
- Payments out of MVP until legal view on carpool cost-sharing vs commercial transport.

## 2026-10-29 - Owner decisions on the proposal (supersede the PENDING block above)
- **No Supabase; plain PostgreSQL + PostGIS.** Why (owner): does not want to depend on Supabase; wants scalability and freedom. Consequence: own auth module in NestJS, S3-compatible storage, Socket.IO for realtime.
- **Release 1 = RYDO Share (carpool) only.** Enterprise and Campus later.
- **Release 1 = mobile app only (Android + iOS).** Web app later on the same API; admin tasks live in an in-app Admin area for now.
- **Google Maps Platform** chosen over Mapbox.
- **Every technology must be replaceable** (adapter rule) and the system must scale without redesign; RYDO is long-term a mobile + web product.
- Rejected: Supabase-only stack (vendor dependence, rules scattered in SQL); Flutter + FastAPI (two languages).

## 2026-11-05 - Release 1 now includes a web app (supersedes "mobile only")
- **Decision:** Build the web application alongside the mobile app in Release 1, to manage everything (admin, HR, operations).
- **How:** One NestJS API and one PostgreSQL database for both; same tables, same roles. Web and app never touch the database directly - only through the API. Web is Next.js in the same monorepo (apps/web).
- **Open:** web for admins only first, or riders too? In-app Admin area: keep minimal or remove?
- **2026-11-05 answer:** Web app is for admins only first (Super Admin, Org Admin, HR, transport/ops). Riders and drivers use the mobile app. Rider web can come later on the same API.

## 2026-11-05 - Phase 0 design choices
- **Background jobs on pg-boss** (queue inside PostgreSQL) behind a `JobQueue` adapter. Why: no Redis needed in Release 1; swap to BullMQ/Redis when load requires. Rejected: BullMQ from day one (extra service to run).
- **User vs membership**: company data hangs off `memberships`, not `users`. Why: multi-company later without migration.
- **Ride plan -> ride -> request -> booking**; GPS, chat, events attach to the ride so Enterprise/Campus reuse the same pipeline.
- **Fixed role enum** in Release 1 (ORG_ADMIN, HR_ADMIN, OPS_ADMIN, RIDER, DRIVER + platform SUPER_ADMIN/SUPPORT); permissions mapped in code.
- **Web auth** via httpOnly cookies + CSRF; mobile via bearer + rotating refresh token; same auth module.

## 2026-11-05 - Team and sign-in
- **Team:** owner + 2 developers. Owner does the initial setup alone; the 2 developers join later. Why it matters: repo, README and conventions must let new devs start without hand-holding.
- **Sign-in (owner left it to Claude):** work email + 6-digit OTP only, no passwords in Release 1. Why: matches the prototype, nothing to store or leak, company email proves employment. Password or SSO can be added later behind AuthService. `users.password_hash` stays nullable.
## 2026-11-05 - Release 1 scope of the v2 prototype features (owner approved Claude's split)
- **In Release 1:** ride PIN, driver request pop-up (20 s), auto-request next best match, women-only rides, no-show after 3 min wait, driver auto-accept own team, share live trip link, long-stop "Everything OK?" check.
- **Release 1.1 (after pilot feedback):** weekly commute planner + auto-book, preferred drivers (tied to planner), waitlist.
- **Later:** masked calls (needs a paid telephony provider); Release 1 uses in-app chat only.
- Why: the kept items are small and drive safety/trust; the deferred ones add the most work or running cost and the app works without them.
## 2026-11-05 - Password sign-in added (changes "OTP only")
- **Decision:** owner asked for password sign-in on the web instead of OTP. Web sign-in now defaults to email + password; "sign in with an email code" stays as a link. API: POST /auth/password/login, POST /me/password; Super Admin can give a first password when adding an Org Admin. Mobile still uses OTP for now.
- **How:** scrypt from Node crypto (no native add-on; npm 11 blocks install scripts), one vague "Email or password is wrong." for every failure, 10 tries/min throttle. Seed gives demo admins the local-only password SEED_DEV_PASSWORD (default Rydo@2026).
- **Open:** forgot-password flow (email code -> set new password) not built yet; HR-approved employees have no password until they set one.
## 2026-11-05 - Build everything on the web first, mobile app after (supersedes "web = admins only")
- **Decision:** the owner has no phone for testing now. All features, including rider and driver screens, are built and tested on the web app first. The mobile app (Expo) comes after, on the same APIs.
- **Why:** lets the owner test every flow end to end from a laptop.
- **Impact:** the web app is no longer admin-only; employees (riders/drivers) get their own web screens. Background GPS remains mobile-only (Phase 4 tracking on web can only simulate).
## 2026-11-06 - Ownership model: Thinkvibes runs RYDO, clients manage their own space
Owner's words: "We are the main product owner for RYDO and we will manage this entirely... if we got clients... we need to setup for them so that they can manage on rydo."
- Two levels, kept separate everywhere:
  1. **RYDO platform (us, Thinkvibes):** Super Admin / Support. We run, host and maintain everything; we onboard each client (create the company, its first admin, offices, rules), switch modules on per client, watch health and usage, and help with support.
  2. **Client company (tenant):** its own Org/HR/Ops admins manage only their own people, drivers, offices, rides and rules. A client never sees another client's data or the platform tools.
- Phase 1 = RYDO Share (carpool) for companies. Later phases (Enterprise transport, Campus buses, payments, subscriptions) plug into the same platform + tenant split, switched on per client.
- Consequence for the build: every feature asks two questions - what does the client admin manage, and what does the RYDO platform team need (onboarding, oversight, support, audit). The platform console must grow with each phase, not be an afterthought.

## 2026-11-06 - Phase 5 hardening choices (Claude, within the owner's "build the whole phase" rule)
- Rate limits count per person (signed-in user; sign-in per IP + email), not per IP: a whole office shares one IP. Sign-in check runs before the limiter.
- GPS points: one partition per UTC day in schema "gps" (Prisma never sees partitions). Nightly + start-up job makes the next 7 days and drops days older than 30 (90 with SOS).
- Realtime across several API servers via the Socket.IO Redis adapter, only when REDIS_URL is set. Staging runs 2 API replicas behind Caddy.
- Row-level security NOT added yet: needs per-request transactions (more DB round trips). Kept for the owner to decide before production; today's wall is the API tenant guard + cross-company tests.
- npm audit: remaining warnings all need major upgrades (NestJS 12, Prisma 7, Zod 4, Expo); not exploitable as used (no multer fileFilter; 100 KB body cap). Upgrades planned as their own task.
- Staging = one Docker server (compose), Caddy HTTPS, nightly pg_dump kept 14 days; the server itself is the owner's paid choice.

## 2026-11-17 - Phase 1 gap APIs: free product, private chat, anonymous surveys
- **Decision:** No payment or pricing model for now: nothing was added for payments, settlements or plans; everything is free. Ride chat is private to the driver and one confirmed rider (admins cannot read it). Survey results are anonymous. Push goes through a PushAdapter (Firebase over HTTPS, a logger when not configured). Announcement history lives in the activity log.
- **Why:** Owner asked for all documented features except payments and pricing. Privacy: the specification allows admin access to chat only with an operational need, which is not defined yet. No package install was possible, so Firebase is called directly.
- **Rejected:** Letting admins read chats by default; storing announcements in a new table; adding the Firebase Admin package.

## 2026-11-25 Shared ride network is opt-in, not open (SUPERSEDED 2026-12-01: rides now show to every company)
- **Decision:** rides can cross companies only inside an opt-in network: RYDO switches it on per client AND the client's Org admin agrees AND the Share licence is active. Non-network companies stay fully private (the company wall is unchanged for them).
- **Why:** clients signed up expecting staff data to stay inside their company, drivers are vetted by their own HR only, and a company without a licence must not ride through another. Cross-company riders see first name, photo, company and vehicle only; safety reports reach both HR teams.

## 2026-12-01 My week has two day choices: Ride and Leave
- **Decision:** a day in My week is either "Ride" (I need a ride; times; the planner books) or "Leave" (no ride). Office and Home were removed from the screens. Stored values are unchanged (Ride = OFFICE; old WFH days read as Leave), so no migration and older clients keep working.
- **Why:** owner: Home and Leave did the same thing (no ride), and "Office" read as a place rather than "I need a ride".
- **Rejected:** a migration renaming the enum (no benefit for users; risk for other clients).
- **Update 2026-12-02:** the calendar only marks leave. Picking a date range saves it as Leave at once (no form); tapping a leave day turns it back into a ride day. Ride days come from "My usual week". Owner: "only leave … not show this form, just select automatically".

## 2026-12-01 Every offered ride shows to every company (replaces the 2026-11-25 opt-in network)
- **Decision:** a ride offered by a verified driver shows to riders of every company on RYDO. No opt-in: the RYDO "Shared ride network" feature and the company "join network" checkbox are removed. A company takes part while it is active and its Share is on with a valid licence; a paused or unlicensed company neither sees nor shows rides across companies. Cross-company privacy is unchanged: riders see the driver's first name, photo, company and vehicle only; safety reports reach both companies' HR; admins still see only their own company's rides.
- **Why:** owner's rule ("if anyone offers a ride, the ride shows to everyone"); a karan@anjali.com rider could not see an Acme Tech ride under the opt-in model.
- **Rejected:** keeping the opt-in (owner said it is not the rule); dropping the company wall for everything (admins, HR data and reports stay per company).

## 2026-11-30 Google Calendar: RYDO's own calendar, free/busy only, person decides clashes
- **Decision:** riders and drivers can connect Google Calendar. RYDO writes only to a "RYDO rides" calendar it creates (scope `calendar.app.created`) and reads only free/busy of the main calendar (`calendar.freebusy`) to spot clashes. Rides go in automatically with a per-ride switch; reminder time and colour are the person's. On a clash the person sets the priority (ask each time / ride first / own events first) and can decide per ride; RYDO never cancels a booking because of a clash. The PIN is never put in a calendar. Refresh tokens are stored encrypted.
- **Why:** owner asked for ride reminders in a separate calendar with manual conflict handling; the narrow scopes avoid reading people's private events and keep the Google review simpler.
- **Rejected:** writing into the person's main calendar (`calendar.events`, too broad); reading event titles to show what clashes; cancelling rides automatically on a clash; an .ics feed (no reminders control, no clash check).

## 2026-11-30 HR adds support people directly; Manage shows only Rider and Driver
- **Decision:** HR (and the Org admin) can create a new Support account with the full employee details form; it is active at once, Support role only, no password (email code). The Manage roles chips show only Rider and Driver; admin and support accounts show their role read-only.
- **Why:** owner wanted a direct way to staff the support desk and a simpler Manage panel.

## 2026-11-27 Company support: a Support role, HR covers by default
- **Decision:** each company's support (issues, safety reports, feedback) goes to people HR gives the Support role; while nobody has it, HR handles it (then the Org admin). Support is an admin-type account role (no riding), and HR may grant only this role.
- **Why:** companies asked for a dedicated support desk without losing the default that HR is always responsible.

## 2026-12-04 - Super admin handles company issues only (prototype)
- **Decision:** the Super admin sees issues a company raises with RYDO, not employee or ride reports. Those, and safety alerts, belong to the company's org admin.
- **Why:** owner's rule. Not applied to the real code yet: RYDO Support there still has People and Reports and safety.

## 2026-12-05 - Super admin prototype features built into the real web app, on top of the existing design
- **Decision:** add only what the prototype had and the real Super admin lacked: a Company issues queue (new `company_issues` table, raised by org admins, worked by RYDO), setup progress with an email reminder, a "What happened" history on each client, and a licence "Update" (dates and notes without renewing, so a paused licence stays paused). Existing pages and design stay as they are; the "Renew or change dates" button is now "Renew", next to "Update".
- **Why:** owner asked to fix the Super admin first, without changing the base design, before the other personas. Setup progress is worked out from live data, so there is no stored progress to keep in step.
- **Branch:** `dipanshu/rydo-webProto`, started from `dipanshu/rydo-api` because only that branch has the migrations the current code needs (`super-admin-console` does not compile its API).

## 2026-12-05 - Phase 1 client care in the Super admin
- **Decision:** billing is per active seat (riders and drivers, not admins) × price a month × months in the cycle; amounts are whole rupees; "overdue" is computed, not stored. Licence reminders go 30, 7 and 1 day before the end, each once, reset when the end date changes. Company issues answer within High 4 h, Normal 24 h, Low 72 h; any RYDO action or reply counts as the first answer. Ride policy templates are fixed presets in `@rydo/shared`, not a table. Deleting a company needs it paused and its name typed, and erases its people who had no other company.
- **Why:** owner asked for these before the first pilot. Fixed presets and computed states keep the data simple; the pause-then-type-name rule makes an accidental delete very unlikely.

## 2026-12-05 - Import employees from a file
- **Decision:** CSV only (Excel "Save as CSV"), up to 1,000 rows, read in the browser and checked by the server before anything is added. No password column; imported people are active at once and sign in with an email code. Roles by import: HR gives employee or support, the Org admin also hr and ops, only RYDO gives Org admin. Teams must exist; only RYDO may create missing teams from a file, and only for rows that are added. The whole import stops if it would pass the seat limit. People already on RYDO are skipped, never changed.
- **Why:** owner wanted both HR and the Super admin to add staff lists in bulk. These rules keep the same limits as adding people one by one (company domain, HR role limits, RYDO owns teams, seat limit) and never move passwords around in files.

## 2026-12-05 - Teams belong to the company; the Org admin sees its account
- **Decision:** HR and the Org admin add, rename and delete their own company's teams (also "Create missing teams" in an import). Offices stay with RYDO. The Org admin (not HR) sees a read-only Company profile (plan, seats, licences, bills, this month) and talks to RYDO on a RYDO support page; HR also sees Reports and Teams & offices. This replaces "Teams must exist; only RYDO may create missing teams" from the import decision.
- **Why:** owner asked that HR can add teams themselves and that they show on the Super admin's Teams card. Offices decide pickup points and ride matching, so RYDO keeps them. Bills and plan are commercial, so only the Org admin sees them.

## 2026-12-05 - Org admin part 2: ratings, pauses, change requests
- **Decision:** a driver's or team's average rating shows only after 5 ratings; teams are ranked by that rating, then by rides offered. HR or the Org admin can pause offering or booking rides for one person (1, 3, 7, 14, 30 days or until lifted, reason required, person emailed); a pause is two columns per feature on the membership, not a new table, and is checked in search, the ride generator, new ride plans and ride requests. Admin accounts and yourself cannot be paused. Company details stay RYDO-owned: the Org admin asks for changes through a Company details issue. What each licence gives is a fixed list in @rydo/shared.
- **Why:** owner asked for this. Five ratings stop one bad or good trip from deciding a ranking. Pauses are lighter than suspending the whole account and need no extra query per screen (one join condition). Change requests reuse the company-issues queue, so RYDO has one place to work from.

## 2026-12-06 - Employee web: port only what the web needs from Anjali's app
- **Decision:** no merge of `anjali/rydo-dev`; port nearby suggestions, alternatives, histories, plan edit, request view, one seat per rider, cancel fixes and chat kept 3 months. Nearby suggestions follow this branch's rules (5 km soft pickup, cross-company network) and are used only in the rider's own search; automatic booking stays strict. Not ported: profile field locking, extra car types, records check, photoRequired, and `additionalPhone` (this branch already has `altPhone`).
- **Why:** owner said "copy only what the web need, and fix problems". The skipped parts would break web editing or duplicate fields that already exist.

## 2026-12-06 - RYDO Share extras
- **Decision:**
  - Ride alerts only notify, on chosen weekdays, up to 5 per person, each ride announced once. The waitlist stays the one-date "book me a seat" tool.
  - Regular rides need one yes from the driver, then book the next 14 days of that leg quietly (no auto-accept noise, one summary), skipping leave and WFH days.
  - Green points = 10 per shared trip + 1 per km (pickup-to-drop straight line x 1.25), for riders and drivers. They are computed on the fly, not stored. Teams count only with 2+ people. Names show as "Rahul S.".
  - Rides around the pickup use a 5 km circle (owner changed it from 500 m the same day) and the window of the search form, and show before a search. Find a ride starts from the browser location when no trip is given.
- **Why:**
  - Owner asked for the suggested Share features and for Rapido/Uber-style icons.
  - Separate alerts avoid surprise bookings, and quiet regular bookings avoid daily spam for the driver.
  - Points computed on the fly need no new table or job and stay correct after cancellations.
  - 5 km shows enough cars and bikes to give a feel for the area. The match itself still decides which rides really go your way.

## 2026-12-06 - No green points, no CO₂; leave can be cut short
- **Decision:**
  - Green points and every CO₂ figure are removed from all personas. Home shows km covered and rides completed this month instead.
  - A leave can be cancelled for one day, cut short from a day onward, or cancelled whole. Usual ride days go back to ride days, and other days become "not planned" (new `POST /me/commute/clear`).
  - Google Calendar clashes are decided in My week too, with the same two choices as in calendar settings.
- **Why:** owner said green points and CO₂ are unnecessary and km and trip counts are what people understand. People could not undo a leave easily.

## 2026-12-06 My week: home first, and each ride day says which way
- **Decision:** My week is three numbered steps (home, usual week, calendar), and steps 2–3 are locked until a home is saved. A ride day can need both rides, only Home → Office or only Office → Home: a leg that is not needed is stored as a null time (no schema change). A tap on a calendar day only opens it; a leave of several days starts from a button.
- **Why:** without a home the planner cannot search, so every later step failed quietly. Many people come in by one route and go back another way (a colleague, a late meeting), so one-way days must be easy. A tap that started a leave surprised people who only wanted to change a day's times.
## 2026-11-18 - Mobile screens follow the RYDO Share prototype, without new packages for now
- **Decision:** All 14 screens of RYDO_Share_Mobile_Prototype.pdf are built in apps/mobile on the existing APIs. Maps and icons are drawn with plain views (one map component, same props, so react-native-maps can replace it in one file); live data is polled (ride 4-5 s, chat 4 s); driver location is simulated until expo-location is added. Prototype items with no API (Quiet ride, No smoking, Call, "N colleagues driving now", detour minutes) are left out rather than faked.
- **Why:** Package installs were blocked in this session, and adding socket.io-client to the mobile package without updating the lock file would break `npm ci` in CI. Masked calls are deliberately "Later" (2026-11-05).
- **Rejected:** Static Google map images (would put a Maps key in the app and bill per view); fake numbers for features the API does not have.

## 2026-11-18 - Saved addresses with one default per kind (Anjali)
- **Decision:** People keep many saved addresses (HOME / OFFICE / OTHER, up to 20) in the existing `saved_places` table, with one default per kind (`is_default`). The default home and office drive "To office / To home" ride search and the commute planner; `/me/home` keeps working and now means "the default home".
- **Why:** Owner asked for multiple editable home and office addresses with a default, searched from the Home screen. Reusing `saved_places` keeps it additive (one column).
- **Rejected:** A partial unique index for the default (Prisma cannot describe it, so `migrate dev` would fight it); the single default is kept in a transaction instead.

## 2026-11-19 - Self sign-up keeps Aadhaar masked; Google checked through an adapter (Anjali)
- **Decision:** Employees sign up themselves (domain must belong to a company on RYDO) with employee ID, manager, contact number and an ID proof; HR approves as before. Aadhaar numbers are stored as `XXXX XXXX 1234`; PAN, passport, driving licence and voter ID numbers in full. The ID photo is private (HR only, 5-minute link, every view audited). "Continue with Google" checks the Google ID token via the `IdentityAdapter` (tokeninfo over HTTPS) against `GOOGLE_OAUTH_CLIENT_IDS`.
- **Why:** UIDAI rules restrict storing full Aadhaar numbers; a masked number plus the photo is enough for HR to check. No package installs were possible, and the adapter rule keeps Google replaceable.
- **Rejected:** Storing full Aadhaar numbers; skipping email proof for Google users whose Google email is unverified.

## 2026-11-19 - One sign-up API for web and mobile (Anjali)
- **Decision:** Mobile uses Dipanshu's sign-up API (`/auth/otp/*` or `/auth/google` with mode/expectDomain, then `POST /me/registration`). Only the last 4 characters of any ID number are sent and stored; no ID photo. Added public `GET /auth/companies?q=` and `GET /auth/companies/:id` for "Find your company". This replaces the earlier "Self sign-up keeps Aadhaar masked" entry above.
- **Why:** Two sign-up APIs for the same data would drift and double the tests; storing only the last 4 characters is safer than masked Aadhaar plus full other IDs and a photo.
- **Rejected:** Keeping both APIs; keeping my `/auth/signup` with ID photo upload.

## 2026-11-19 - Driver sign-up: Uber-style checklist, government checks behind an adapter (Anjali)
- **Decision:** Drivers finish a checklist (photo, licence both sides, vehicle, RC, insurance, 3 vehicle photos, safety guidelines). Licence, RC and insurance are checked against Sarathi/Vahan through a DOCUMENT_CHECK adapter; until a provider is chosen it is "off" (HR checks by eye). HR keeps one "Verify driver" button; a failed check needs an explicit, audited "verify anyway". PUC skipped for now.
- **Why:** Matches what drivers know from Uber; insurance and photos replace an in-person inspection; the adapter keeps the paid provider swappable and out of tests.
- **Rejected:** Per-document approval (owner prefers one button); background check and payouts (employees are HR-approved; RYDO takes no payments).

## 2026-11-20 - Admin accounts never ride or drive (Anjali)
- **Decision:** Company, HR and ride desk admins (ORG_ADMIN, HR_ADMIN, OPS_ADMIN) use admin-only accounts. The API refuses every ride and drive route for them with `ADMIN_ACCOUNT` (403), via `@MembersOnly()` in the OrgGuard; admins still watch live trips (`GET /rides/:id/live`). Giving someone an admin role drops their Rider and Driver roles. An admin who wants to carpool signs up separately with their own work email ("separate ID"). In the app, admin accounts open on Admin and see only the Admin and Menu tabs.
- **Why:** Owner wants the people who approve employees and drivers kept apart from the carpool itself; enforcing it in the API means web and app follow the same rule.
- **Rejected:** A generated HR login ID (new sign-in type); hiding ride screens in the app only (HR could still ride from the web); blocking HR only (owner chose all company admins).

## 2026-11-24 - Merging dipanshu/rydo-web: his driver application is the base, ours added on top (Anjali)
- **Decision:** Where both branches built the same thing, Dipanshu's version wins: the driver application (details on the driver profile: date of birth and one licence class; `INSURANCE` document kind; `fileBack` upload; the rule-based vehicle check before HR) and the admin rule (OrgGuard blocks admin accounts on every `share` route; `@AdminMayUse()` for exceptions such as the live trip view). Our `@MembersOnly()` is removed. Kept from our branch on top: 7 car types (`CAR_TYPES`), the government-record check (`DocumentCheckService` + DOCUMENT_CHECK adapter, now on `INSURANCE` and the profile's date of birth/class, with HR's audited "verify anyway" via `ignoreFailedChecks`), and the app's step checklist (`checklist` in `GET /driver/profile` and `GET /admin/drivers`).
- **Why:** Owner asked to accept incoming changes but keep our features. One driver model avoids two migrations adding the same columns.
- **Rejected:** Hunk-by-hunk "accept incoming" (left mixed code that did not compile); taking only incoming files (lost car types, records checks and the app's driver steps).

## 2026-11-24 - Driver sign-up: the driver sends a request, HR approves (Anjali)
- **Decision:** Once the licence, vehicle, RC and insurance are uploaded, the driver taps "Send request to HR" (`POST /driver/application`) and the request goes to the company's HR. RYDO's automatic vehicle check still runs, but it is information for HR, not a gate. HR's "Verify driver" makes the person a driver (DRIVER role) and marks their vehicle verified, so they can publish rides. Profile photo, vehicle photos and guidelines are shown to HR as still open, not required.
- **Why:** Owner wants HR to be the one who approves drivers for now. Before this, the app never sent the request, and HR only saw requests that had passed every automatic check, so app drivers never reached HR.
- **Rejected:** Keeping the automatic check as a gate before HR (Dipanshu's merged flow).

## 2026-11-25 - Ride search also suggests nearby and partway rides (Anjali)
- **Decision:** The rider's search (`POST /rides/search`) returns direct matches (route within the company's pickup distance of both pickup and drop) first, then up to 10 "nearby suggestions" (`nearby: true`): the route passes within max(3 km, 3 × pickup distance) of the pickup/drop, or the ride starts/ends somewhere between them, as long as it carries the rider at least 40% of the way and in the right direction. Each result has `pickupPoint`/`dropPoint` (where to meet and leave the car). Requesting a suggestion stores those meeting points for the driver. Automatic booking (My week) and the waitlist stay strict.
- **Why:** Owner wants riders to see rides that start or end near or between their points, not only exact route matches.
- **Rejected:** Widening the company radius for everyone (would hide which rides need a walk and change auto-booking).

## 2026-12-08 - Web downloads as PDF through the print window, not a PDF package (Dipanshu)
- **Decision:** Company data and the monthly report are built as one document (`apps/web/src/lib/documents.ts`). It is either saved as a CSV for Excel or shown as a styled A4 page in a hidden frame, where the browser's print window saves it as a PDF. The JSON download is gone from the screen.
- **Why:** Owner wanted PDF or CSV instead of JSON, and "Excel" files that look good. Printing gives a real, well-formatted PDF with no new package and no server work, and one document feeds both formats.
- **Rejected:** A PDF library in the web app or API (a new dependency and a bigger bundle; still open for emailed PDF attachments). Word (.docx) files (a package, and nobody asked for editing).

## 2026-12-08 - "On hold", "Qualified" and "Rejected" are labels only (Dipanshu)
- **Decision:** The licence and company status `SUSPENDED` shows as "On hold", and the enquiry statuses `COMPLETED`/`CLOSED` show as "Qualified: form link sent"/"Rejected". Database values and API enums are unchanged.
- **Why:** Owner asked for the new words. Changing labels needs no migration and keeps the mobile app and existing data working.
## 2026-12-15 - RYDO Campus Phase 1 data choices (Dipanshu)
- **Decision:** Clients get a kind (COMPANY / SCHOOL / COLLEGE). A company holds Share and Enterprise, a school or college only Campus (owner, 2026-12-09); the API refuses other licences with `PRODUCT_NOT_ALLOWED`. The Campus licence counts students (`seat_limit`) and buses (`vehicle_limit`).
- **Decision:** School buses live in their own `campus_buses` table, not in carpool `vehicles`. Why: a carpool vehicle belongs to an employee driver profile and the database allows at most 6 seats; changing that would touch every Share query. Trips (Phase 2) still reuse `rides` and `vehicle_locations`.
- **Decision:** Bus papers (fitness, insurance, permit, PUC) are dated columns on the bus, and a missing date blocks the bus like an expired one. Stops store lat/lng as plain numbers (no PostGIS yet); Phase 2 can add a geography column when it needs distance queries.
- **Decision:** A student has one current stop (`students.stop_id`), not a `student_stop_assignments` history table; changes are in the audit log. The regular crew sits on the route (bus, driver, attendant); day-by-day changes come with trips in Phase 2.
- **Decision:** Drivers and attendants are records first. With an email they get a BUS_DRIVER / ATTENDANT sign-in; parents are invited by email and sign in with an email code. Why: sign-in by mobile number needs a paid SMS provider (open point). BUS_DRIVER is separate from the carpool DRIVER role.
- **Decision:** Removing a parent's last link takes the PARENT role away, marks the membership LEFT if no role is left, and revokes every open session.
- **Rejected:** Reusing `vehicles` for buses; a stop-assignment history table in Phase 1; phone OTP for parents now.


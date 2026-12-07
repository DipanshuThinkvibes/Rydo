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

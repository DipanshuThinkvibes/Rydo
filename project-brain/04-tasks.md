# Tasks

## Now
- [ ] Open PRs for dipanshu/rydo-api and dipanshu/rydo-web (2026-12-07 work) and get them reviewed
- [ ] Remove the demo routes and Talent Bridge before real use: `node scripts/demo-routes/remove-demo-data.js` and `node scripts/demo-talentbridge/remove-demo-data.js` (with `npx dotenv -e .env --`) in services/api
- [ ] Confirm pricing and the mobile app status for the client demo script
- [ ] Review and commit the employee persona work (2026-12-06), then open a PR
- [ ] Review and commit the RYDO Share extras (rides around pickup, ride alerts, regular rides, ride wishes, history counts, leave fix, calendar card in My week; green points and CO₂ removed; 2026-12-06)
- [ ] Remove the Jaipur Junction demo rides before real use: `npx dotenv -e .env -- node scripts/demo-around/remove-demo-data.js` in services/api
- [ ] Remove the 2026-12-06 browser test data: stop Rahul Sharma's test plan on /drive (cancels Anita's seat)
- [x] Review the three-persona prototype; Super admin part built (branch dipanshu/rydo-webProto, 2026-12-05)
- [ ] Decide whether HR (not only the Org admin) may send "Request a change" for company details
- [ ] Ask Thinkvibes HR to set each imported person's Office, so per-office team counts are right
- [ ] Org admin screen for bills and the monthly report (today they arrive only by email)
- [ ] Decide the real email address org admins reply to (bills and reports say "reply to this email")
- [ ] Then build the Org admin and Employee parts of the prototype
- [ ] Owner: switch on Google Calendar: enable Google Calendar API, add redirect URI `<web>/calendar/callback` and scopes `calendar.app.created` + `calendar.freebusy` on the OAuth client, set `GOOGLE_CLIENT_SECRET` (and `CALENDAR_TOKEN_KEY`) in `.env`; then try a real connect. Plan Google app verification before >100 users.
- [ ] Commit today's work (My trips toggle, My week, HR picklists, Add support person, Google Calendar) on its own branch and open a PR
- [ ] Campus Phase 1 (branch `campus`): run `npm test -w @rydo/api`, `npx tsc --noEmit` and `npx eslint src` in apps/web, fix anything they find, then open the PR
- [ ] Campus Phase 2: driver, attendant and parent apps; daily trips per route and leg (skip holidays), GPS, boarding marks, handover codes, incidents, parent alerts
- [ ] Owner, Campus open points: parent sign-in by mobile OTP (needs a paid SMS provider), GPS from phone only or a bus device, which classes need a handover code, pricing, teachers on bus duty
- [ ] Before the pilot: set `REQUIRE_PROFILE_PHOTO=true` again in Anjali's local `.env` (switched off 2026-11-24 for testing)
- [ ] Everyone who ran our old `20261121100000_driver_signup` migration (Anjali's dev and test databases): reset the local database, because that migration was replaced by `20261121100000_document_records_check` in the merge with dipanshu/rydo-web
- [ ] Owner: rotate the Google Maps key that is in git history (first commit, services/api/.env.test) and use a separate server key for Places/Routes
- [ ] Screens (web + mobile) for the new APIs: ride chat, issue reports, feedback form + admin feedback dashboard, surveys, announcements, emergency contacts, profile photo and rating card, car-type/AC filters
- [ ] Set up Firebase (FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY) so phone push is actually delivered
- [ ] Owner: choose and pay for a staging server + domain + SMTP; then follow docs/deploy/staging.md
- [ ] Owner: decide on PostgreSQL row-level security (second tenant wall; costs extra DB round trips per request)

## Next
- [ ] Mobile: test the prototype screens on a phone with seeded users; then native packages: react-native-maps (swap components/route-map.tsx), expo-location (background GPS, replaces the simulator), expo-image-picker (driver documents, profile photo), expo-notifications (push via /me/devices), socket.io-client (replace polling)
- [ ] Spike: background GPS with expo-location vs Transistor library on physical devices
- [ ] Off-server backup copies + uptime monitor on staging
- [ ] Major upgrades to clear npm audit warnings: NestJS 12, Prisma 7 (prisma.config.ts), Zod 4, Expo 52+
- [ ] Faster hot paths if needed: /me does several queries; one API process handles ~190-360 req/s (run 2+ processes)
- [ ] Legal view on carpool cost sharing
- [ ] Monthly settlement email, and a real PDF file attachment for emails (downloads in the web app already save as PDF through the print window, no package; payments/pricing intentionally not built)

- [ ] Pick the document-check provider (Surepass / Cashfree / Signzy), add its adapter and key
- [ ] Web Drive page: upload insurance, licence back and vehicle photos (web drivers can't be verified until then)
- [ ] Web menu: hide ride/drive pages for admin accounts (API already refuses them with ADMIN_ACCOUNT)
- [ ] Existing admins with rides or bookings: decide whether to cancel them (they can no longer manage them)

## Later
- [ ] Remove the Thinkvibes Reports demo data before real use: `node scripts/demo-reports/remove-demo-data.js` in services/api (list: docs/guides/thinkvibes-demo-report-data.pdf)
- [ ] Restore the dev database after the 2026-12-05 test wipe (RYDO admin from backup; redo Thinkvibes onboarding)
- [ ] Make the e2e `resetDb` refuse any database whose name does not end in `_test`
- [ ] Pilot with one company, then App Store + Play Store
- [ ] Masked calls; Enterprise module; Campus Phases 3-4 (requests, notices, reports, college passes, fees); payments and subscriptions (switched on per client in the owner console)

## Done (recent)
- [x] Super admin Dashboard rename, Needs attention text style, monthly report month picker + CSV download, History card removed, dark-mode bar tracks, Title Case for all web titles and menu labels, balanced client page columns (2026-12-08, not committed; review, then commit on a task branch and open a PR)
- [x] Super admin round 3: PDF/CSV downloads, Download/Delete company in the top bar, Hold / On hold, Qualified / Rejected, status colours, dark-mode lime chips, Dashboard icons (2026-12-08, not committed; review, then commit on a task branch and open a PR)
- [x] Employee persona on the web, ported from Anjali's app (2026-12-06, not committed)
- [x] Org admin part 2: Reports, Feedback, employee page (edit, roles, suspend, pause offering/booking), teams per office, company details change request, licence features (2026-12-05, not committed)
- [x] Org admin screen for company issues (RYDO support page, 2026-12-05)
- [x] Org admin: teams by HR / Org admin, Company profile (plan, seats, licences, bills, this month), RYDO support page, menu (2026-12-05, branch dipanshu/rydo-webProto, not committed)
- [x] Import employees from a CSV file: HR / Org admin and Super admin (2026-12-05, branch dipanshu/rydo-webProto, not committed)
- [x] Google Calendar for riders and drivers (RYDO rides calendar, reminders, per-ride switch, clash priority), HR "Add support person", HR picklists, My trips Ride/Drive toggle, My week medium calendar (2026-11-30, not committed)
- [x] Merged dipanshu/rydo-web into anjali/rydo-dev: incoming driver application and admin rule, plus our car types, records checks and app driver steps (2026-11-24, Anjali, not committed)
- [x] Driver sign-up like Uber: checklist, insurance, vehicle photos, licence back, government-record checks adapter, guidelines (2026-11-19, Anjali, not committed)
- [x] Mobile catches up with the web: forgot password, account (photo, email check, password), notifications, messages, preferred drivers, waitlist, help pages, contact us, and admin tools (/manage) (2026-11-19, Anjali, not committed)
- [x] Mobile sign-up on Dipanshu's sign-up API + company search (`GET /auth/companies`); merged dipanshu/rydo-web into anjali/rydo-dev (2026-11-19, Anjali, merge staged, not committed)
- [x] Mobile: all 14 RYDO Share prototype screens on the existing APIs, plus report a problem (2026-11-18, Anjali, not committed)
- [x] Phase 1 gap APIs: issue reports, ride chat, feedback + surveys + insights, announcements, push, emergency contacts, blocks, profile card, car type + AC filters (2026-11-17, branch dipanshu/rydo-api)
- [x] Release 1.1: preferred drivers, waitlist, commute planner (My week) (2026-11-06)
- [x] Phase 5: GPS day partitions, Redis option, reports + CSV, company activity log, per-person rate limits, security tests, load test, Docker staging kit + backups (2026-11-06)
- [x] Phase 4: live trips, Socket.IO, simulator, SOS, long stop, off-route, share link, ratings (2026-11-06)
- [x] Owner console + Ops rides map (2026-11-06)
- [x] Maps everywhere + modern UI (2026-11-05)
- [x] Phases 1-3 + web rider/driver screens (2026-11-05)

## Build plan (web-first, agreed 2026-11-05)
1-5 done on the web (see journal). 6. Mobile catch-up on the same APIs, device testing, pilot.

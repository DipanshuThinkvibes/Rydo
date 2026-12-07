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
- [ ] Owner: rotate the Google Maps key that is in git history (first commit, services/api/.env.test) and use a separate server key for Places/Routes
- [ ] Screens (web + mobile) for the new APIs: ride chat, issue reports, feedback form + admin feedback dashboard, surveys, announcements, emergency contacts, profile photo and rating card, car-type/AC filters
- [ ] Set up Firebase (FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY) so phone push is actually delivered
- [ ] Owner: choose and pay for a staging server + domain + SMTP; then follow docs/deploy/staging.md
- [ ] Owner: decide on PostgreSQL row-level security (second tenant wall; costs extra DB round trips per request)

## Next
- [ ] Mobile app (Expo) on the same APIs: sign-in, Find a ride, My trips + live map, Drive + background GPS, push notifications
- [ ] Spike: background GPS with expo-location vs Transistor library on physical devices
- [ ] Off-server backup copies + uptime monitor on staging
- [ ] Major upgrades to clear npm audit warnings: NestJS 12, Prisma 7 (prisma.config.ts), Zod 4, Expo 52+
- [ ] Faster hot paths if needed: /me does several queries; one API process handles ~190-360 req/s (run 2+ processes)
- [ ] Legal view on carpool cost sharing
- [ ] PDF reports and monthly settlement email (needs a PDF package; payments/pricing intentionally not built)

## Later
- [ ] Remove the Thinkvibes Reports demo data before real use: `node scripts/demo-reports/remove-demo-data.js` in services/api (list: docs/guides/thinkvibes-demo-report-data.pdf)
- [ ] Restore the dev database after the 2026-12-05 test wipe (RYDO admin from backup; redo Thinkvibes onboarding)
- [ ] Make the e2e `resetDb` refuse any database whose name does not end in `_test`
- [ ] Pilot with one company, then App Store + Play Store
- [ ] Masked calls; Enterprise module; Campus module; payments and subscriptions (switched on per client in the owner console)

## Done (recent)
- [x] Employee persona on the web, ported from Anjali's app (2026-12-06, not committed)
- [x] Org admin part 2: Reports, Feedback, employee page (edit, roles, suspend, pause offering/booking), teams per office, company details change request, licence features (2026-12-05, not committed)
- [x] Org admin screen for company issues (RYDO support page, 2026-12-05)
- [x] Org admin: teams by HR / Org admin, Company profile (plan, seats, licences, bills, this month), RYDO support page, menu (2026-12-05, branch dipanshu/rydo-webProto, not committed)
- [x] Import employees from a CSV file: HR / Org admin and Super admin (2026-12-05, branch dipanshu/rydo-webProto, not committed)
- [x] Google Calendar for riders and drivers (RYDO rides calendar, reminders, per-ride switch, clash priority), HR "Add support person", HR picklists, My trips Ride/Drive toggle, My week medium calendar (2026-11-30, not committed)
- [x] Phase 1 gap APIs: issue reports, ride chat, feedback + surveys + insights, announcements, push, emergency contacts, blocks, profile card, car type + AC filters (2026-11-17, branch dipanshu/rydo-api)
- [x] Release 1.1: preferred drivers, waitlist, commute planner (My week) (2026-11-06)
- [x] Phase 5: GPS day partitions, Redis option, reports + CSV, company activity log, per-person rate limits, security tests, load test, Docker staging kit + backups (2026-11-06)
- [x] Phase 4: live trips, Socket.IO, simulator, SOS, long stop, off-route, share link, ratings (2026-11-06)
- [x] Owner console + Ops rides map (2026-11-06)
- [x] Maps everywhere + modern UI (2026-11-05)
- [x] Phases 1-3 + web rider/driver screens (2026-11-05)

## Build plan (web-first, agreed 2026-11-05)
1-5 done on the web (see journal). 6. Mobile catch-up on the same APIs, device testing, pilot.

---
project: RYDO
status: active
last_log: 2026-12-08
---

# Progress

## Current state
Web-first build of Release 1 (RYDO Share, carpool for companies) is complete through Phase 5 on the web: admin portal, rider and driver screens with live Google maps, RYDO owner console (client onboarding, features, seat limits, support view, activity, health), Ops rides map, live trips (simulator, PIN boarding, SOS, share link, ratings), reports + CSV, company activity log, security hardening, load test, and a Docker staging kit with HTTPS and nightly backups. 99+ API e2e tests pass. Phase 1 gap APIs (issue reports, ride chat, feedback + surveys + insights, announcements, push registration + sending, emergency contacts, blocks, profile photo/rating card, car-type + AC filters) are built on branch dipanshu/rydo-api (see ENGAGEMENT_API.md in services/api); they have no web or mobile screens yet. Mobile app (Expo): all 14 screens of the RYDO Share prototype are built on the existing APIs (rider, driver, commute, admin; see journal 2026-11-18-anjali), not yet run on a phone; maps/icons drawn without packages, live data polled, driver GPS simulated. Mobile now mirrors the web pages (menu, account hub, admin, RYDO owner console with support view, light/dark theme). Admin accounts (ORG/HR/OPS) are admin-only: the API refuses ride and drive routes for them (2026-11-20). Since 2026-12-01 every offered ride shows to riders of every company on RYDO (no opt-in network). Riders and drivers can connect Google Calendar (2026-11-30): rides go into a "RYDO rides" calendar with reminders, a per-ride switch and clash choices; it is off until the owner sets the Google client secret. Payments and pricing are deliberately not built: everything is free for now. Ownership model: Thinkvibes runs RYDO; clients manage only their own company. On 2026-11-24 dipanshu/rydo-web was merged into anjali/rydo-dev: Dipanshu's driver application (vehicle check before HR) is the base, with our 7 car types, government-record checks and app driver checklist on top. On 2026-12-07 anjali/rydo-dev was combined with dipanshu/rydo-api and dipanshu/rydo-web on branch dipanshu/rydo-combined: web from Dipanshu, mobile app from Anjali, backend from both (Dipanshu's ride matching and cross-company rules, plus Anjali's additional phone, cancel reasons, ride start watch, nearby vehicles, ride edit and document checks).

## Milestones
- [x] Three-persona prototype (2026-12-04), waiting for review
- [x] Project brain, git, source review, architecture proposal, prototype v2
- [x] Phase 0 data model, API list, design system
- [x] Phase 1 Foundation (auth, tenancy, admin web)
- [x] Phase 2 Driver verification
- [x] Phase 3 Rides, matching, booking + web rider/driver screens + Ops map
- [x] Owner console (RYDO platform side)
- [x] Phase 4 Live trips on the web (simulator; real GPS needs phones)
- [x] Phase 5 Hardening + staging kit (staging server itself not rented yet)
- [x] Phase 1 gap APIs (backend only; screens still to build)
- [ ] Screens for chat, issue reporting, feedback, surveys, safety contacts and profile photo (web and mobile)
- [ ] Staging server live (owner picks and pays for a server)
- [x] Mobile screens from the RYDO Share prototype (all 14, on the same APIs)
- [x] Mobile self sign-up (find company, details, email code or Google) on the shared sign-up API
- [x] Mobile has the web's employee and company-admin features (owner console, ops map and CSV stay web-only)
- [ ] Mobile: run on a phone, add native packages (maps, background GPS, photo picker, push, sockets), real-phone GPS test
- [ ] RYDO Campus Phase 1 (set up the institute): built on branch `campus` 2026-12-15, checks not yet run
- [ ] RYDO Campus Phase 2 (run the day: driver, attendant and parent apps)
- [ ] Pilot with one company
- [ ] Release 1 in App Store + Play Store

- [x] Super admin: company issues, setup progress, client history, licence update (2026-12-05, branch dipanshu/rydo-webProto, not merged)
- [x] Super admin phase 1 client care: licence reminders, plans and bills, issue priority/answer time/replies, ride policy templates, monthly report, messages to org admins, data export and delete (2026-12-05, same branch, not merged)
- [x] Import employees from a CSV file, for HR / Org admin and the Super admin (2026-12-05, same branch, not committed)
- [x] Org admin: HR and Org admin manage teams (shown on the Super admin Teams card), Company profile, RYDO support (2026-12-05, same branch, not committed)
- [x] Org admin part 2: new Reports tiles and teams by rating, slimmer Feedback, employee page with edit and ride pauses, teams per office, company details change request, licence features (2026-12-05, same branch, not committed)
- [x] Employee persona on the web matched to Anjali's app: nearby suggestions, alternatives, history, posted ride edit page, seat request page, My week date range, chat after completion (2026-12-06, same branch, not committed)
- [x] RYDO Share extras: car/bike icons in 5 km around the pickup with auto location, ride alerts, regular rides with one driver, ride wishes, trip counts in history, new bike icon, leave cut short or cancelled, Google Calendar card in My week, My week in steps with home first and one-way days (Home → Office or Office → Home only); green points and CO₂ removed (2026-12-06, same branch, not committed)
- [x] Super admin: Overview renamed Dashboard, monthly report for any month with CSV download (API + e2e), History card removed from the client page (columns rebalanced), bar tracks follow dark mode, Title Case for every web title and menu label (2026-12-08, branch dipanshu/rydo-combined, not committed)
- [x] Super admin round 3: company data and monthly report as PDF (print) or CSV instead of JSON, Download/Delete company in the client top bar, licence Hold / On hold, enquiry Qualified / Rejected labels, a colour per status in both themes, dark-mode lime chips and buttons, Dashboard card icons, "Inactive company" button label (2026-12-08, same branch, not committed)
- [x] Sign-in checks the company first; Now/Later in Find a ride; rider/driver home tiles; full-width admin pages; per-employee History; Client announcements; Put on hold for clients; demo data for every persona and a second client, Talent Bridge (2026-12-07; API on dipanshu/rydo-api, web on dipanshu/rydo-web)

## Start here next time
1. Owner decision: rent a staging server (guide: docs/deploy/staging.md) and decide on PostgreSQL row-level security.
2. Build web and mobile screens for the new APIs (chat, issues, feedback, surveys, emergency contacts, photo). Rotate the Google key that was committed in git history.
3. Mobile app: `npm run build -w @rydo/shared`, typecheck, run in Expo and test every prototype screen; then add expo-location (background GPS), react-native-maps, expo-image-picker, expo-notifications, socket.io-client.

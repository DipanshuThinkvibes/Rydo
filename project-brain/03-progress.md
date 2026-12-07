---
project: RYDO
status: active
last_log: 2026-12-07
---

# Progress

## Current state
Web-first build of Release 1 (RYDO Share, carpool for companies) is complete through Phase 5 on the web: admin portal, rider and driver screens with live Google maps, RYDO owner console (client onboarding, features, seat limits, support view, activity, health), Ops rides map, live trips (simulator, PIN boarding, SOS, share link, ratings), reports + CSV, company activity log, security hardening, load test, and a Docker staging kit with HTTPS and nightly backups. 99+ API e2e tests pass. Phase 1 gap APIs (issue reports, ride chat, feedback + surveys + insights, announcements, push registration + sending, emergency contacts, blocks, profile photo/rating card, car-type + AC filters) are built on branch dipanshu/rydo-api (see ENGAGEMENT_API.md in services/api); they have no web or mobile screens yet. Since 2026-12-01 every offered ride shows to riders of every company on RYDO (no opt-in network). Riders and drivers can connect Google Calendar (2026-11-30): rides go into a "RYDO rides" calendar with reminders, a per-ride switch and clash choices; it is off until the owner sets the Google client secret. Payments and pricing are deliberately not built: everything is free for now. Ownership model: Thinkvibes runs RYDO; clients manage only their own company.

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
- [ ] Mobile app on the same APIs, real-phone GPS test
- [ ] Pilot with one company
- [ ] Release 1 in App Store + Play Store

- [x] Super admin: company issues, setup progress, client history, licence update (2026-12-05, branch dipanshu/rydo-webProto, not merged)
- [x] Super admin phase 1 client care: licence reminders, plans and bills, issue priority/answer time/replies, ride policy templates, monthly report, messages to org admins, data export and delete (2026-12-05, same branch, not merged)
- [x] Import employees from a CSV file, for HR / Org admin and the Super admin (2026-12-05, same branch, not committed)
- [x] Org admin: HR and Org admin manage teams (shown on the Super admin Teams card), Company profile, RYDO support (2026-12-05, same branch, not committed)
- [x] Org admin part 2: new Reports tiles and teams by rating, slimmer Feedback, employee page with edit and ride pauses, teams per office, company details change request, licence features (2026-12-05, same branch, not committed)
- [x] Employee persona on the web matched to Anjali's app: nearby suggestions, alternatives, history, posted ride edit page, seat request page, My week date range, chat after completion (2026-12-06, same branch, not committed)
- [x] RYDO Share extras: car/bike icons in 5 km around the pickup with auto location, ride alerts, regular rides with one driver, ride wishes, trip counts in history, new bike icon, leave cut short or cancelled, Google Calendar card in My week, My week in steps with home first and one-way days (Home → Office or Office → Home only); green points and CO₂ removed (2026-12-06, same branch, not committed)
- [x] Sign-in checks the company first; Now/Later in Find a ride; rider/driver home tiles; full-width admin pages; per-employee History; Client announcements; Put on hold for clients; demo data for every persona and a second client, Talent Bridge (2026-12-07; API on dipanshu/rydo-api, web on dipanshu/rydo-web)

## Start here next time
1. Owner decision: rent a staging server (guide: docs/deploy/staging.md) and decide on PostgreSQL row-level security.
2. Build web and mobile screens for the new APIs (chat, issues, feedback, surveys, emergency contacts, photo). Rotate the Google key that was committed in git history.
3. Then the mobile app (Expo) on the same APIs: sign-in, Find a ride, My trips with live map, Drive with background GPS (replace the web simulator).

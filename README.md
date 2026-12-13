# RIGID Steel & Glass apps

One codebase, two iPhone apps:

- **RIGID Crew**: sign in by email code, pick a job, clock in and out (location saved only at those two moments, with an off-site warning), unpaid breaks, photos with captions and a note (saved as typed), clock-ins and photos work without signal, directions to the job, notes from Noah, jobs Noah put them on listed first, today's hours and an overtime heads-up, reminders to clock out and an optional weekday clock-in reminder, "My week" with last week, breaks, notes, whether it was approved, and what Noah changed on any shift, a break reminder, and a warning card if an offline clock-out couldn't be saved.
- **RIGID Owner**: getting-started checklist, dashboard with date ranges (hours, labor, this week vs last, projected profit, owed, alerts incl. overtime and a failed report email, estimate accuracy, today's hours, clock someone out), jobs with search, due dates, crew lineup per job, a live bid check, costing, profit per crew hour, expenses, payments, photos with a full-screen viewer, notes, directions and site pin, shift review with reasons, person and job filters, map links, corrections with change history and missed shifts, crew list with weekly pay and 4-week history, a shareable sign-in message for new crew, pay-week approval lock, payroll and time detail CSVs, job CSVs, a shareable job sheet for the crew, deleted-shift log, report and company settings with a test send and an on-screen preview.
- **Email report** (daily or weekly): total hours and labor, hours by person with overtime and pay, hours by day, hours by job with estimate used, past-due and due-soon jobs, deleted shifts, every shift with notes, flags and captioned photo links, plus a CSV that marks corrected shifts. The subject says how many things need a look.

A daily or weekly hours email (HTML + CSV, photo links) goes to the address set in the Owner app.

## Stack
Expo (React Native, TypeScript) · Supabase (Postgres with row level security, Auth, Storage, Edge Functions, pg_cron) · Resend (email) · EAS Build / TestFlight.

## Layout
- `src/app/` screens (Expo Router). `(crew)` and `(owner)` tab groups.
- `src/lib/` Supabase client, auth, location, photos, data loading.
- `supabase/functions/_shared/core/` pure logic shared by app and server: time zones, overtime, job costing, geofence, report builder, validation.
- `supabase/functions/send-report/` hourly email job (and the owner's test send). `invite-crew/` owner adds crew. `delete-account/` in-app account deletion (Apple requires it).
- `supabase/migrations/` database tables, security rules, storage, schedule.
- `tests/` unit tests (vitest) and database rule tests (local Postgres).
- `SPEC.md` full build spec. `IMPROVEMENT_LOG.md` what changed in each round. `PRIVACY.md` draft privacy policy and App Store privacy answers. `HOW-TO.md` how the owner and crew download the apps and use them.

## Check everything
```bash
npm install --legacy-peer-deps
bash scripts/check.sh
```
Runs typecheck, unit tests, database rule tests (needs Postgres 16 binaries) and an iOS bundle of both apps.

## Go live (needs Noah's accounts; nothing here is created yet)
1. Create a Supabase project. Run `supabase/migrations/*.sql` in order (SQL editor or `supabase db push`).
2. Enable pg_cron and pg_net, store the service key in Vault as `service_role_key`, then run the commented `cron.schedule` lines with the project ref filled in: `auto-close-shifts` and `send-report` (end of `0002_storage_cron.sql`) and `trim-old-locations` (end of `0020_trim_old_locations.sql`).
3. In Auth settings: turn on email OTP, turn off public sign-ups (the app uses `shouldCreateUser: false`; crew are added with the Add to crew button).
4. Create a Resend account, verify Noah's domain, then set function secrets: `RESEND_API_KEY`, `REPORT_FROM` (for example `RIGID Reports <reports@noahs-domain.com>`).
5. Deploy functions: `supabase functions deploy send-report invite-crew delete-account`.
6. Copy `.env.example` to `.env` for a local run (project URL and anon key). For an iPhone build, set those same two names as EAS environment variables, not in git: `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. A build without them stops instead of installing an app that cannot sign in.
7. In Supabase Auth, add Noah's email as the first user (the first account becomes the owner). He signs in to RIGID Owner with an email code, then adds crew from the Crew tab.
8. In RIGID Owner > Reports, set the report email and tap Send a test report now to confirm email works.
9. For App Review, add one demo crew login with a password in Supabase Auth and put it in the review notes (see PRIVACY.md).
10. Apple Developer Program for Noah's company, change the bundle ids in `app.config.ts`, then `npx eas-cli build -p ios --profile crew` and `--profile owner` (profiles are in `eas.json`; each sets APP_VARIANT and bumps the build number), then `npx eas-cli submit -p ios --profile crew` (and owner) for TestFlight.

## Run on a phone during development
```bash
cp .env.example .env   # fill it in
npx expo start              # crew app
APP_VARIANT=owner npx expo start
```
Location, camera and the photo picker need a development build (`npx eas-cli build -p ios --profile crew-dev` or `owner-dev`), not Expo Go. Those profiles use expo-dev-client, which is already installed.

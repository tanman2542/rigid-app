# RIGID Steel & Glass apps

One codebase, two iPhone apps:

- **RIGID Crew**: pick a job, clock in and out (location saved only at those two moments, with an off-site warning), unpaid breaks, photos with captions and a note, "My week" hours and estimated pay.
- **RIGID Owner**: dashboard, jobs, shift review, crew list, pay-week approval, CSV export, and an hours report preview.

By default the apps run **standalone**: sign-in is a tap, and all data stays on the phone. No Supabase project, Resend account, or other backend is required. When `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are set, the same screens use the existing online path (email codes, shared database, report email).

## Try it now (zero setup)

You need Node 22 and this repo. No `.env` file is required.

```bash
npm install --legacy-peer-deps
npx expo start              # RIGID Crew
```

Then:

- Press `w` for the browser, or scan the QR code with **Expo Go** on a phone.
- On the sign-in screen, tap **Alex Rivera** or **Jordan Hale**.
- Clock in, start a break, add a note, clock out, then open **My week**.

Owner app, in a second terminal:

```bash
APP_VARIANT=owner npx expo start
```

Tap **Noah**. Dashboard, Jobs, Shifts, Crew, and Reports all load with sample jobs and hours.

## Web builds for Cloudflare Pages

Crew and Owner stay two separate websites. There is no switcher from one into the other.

```bash
npm run build:web:crew    # writes dist-crew/
npm run build:web:owner   # writes dist-owner/
```

Deploy `dist-crew/` to one Cloudflare Pages project and `dist-owner/` to another. Each folder already has `_redirects` so routes like `/jobs/...` load the app, plus iPhone Safari Home Screen tags titled **RIGID Crew** or **RIGID Owner**.

On the phone, open that Pages URL in Safari, tap Share, then **Add to Home Screen**.

Standalone notes:

- Data stays on that browser or phone. Crew and Owner each keep their own copy until real accounts are connected.
- **Start over with sample data** on the sign-in screen resets the sample company.
- Photos use the camera or library when the device allows it. If a browser or Expo Go cannot open the camera, clock-in, notes, and hours still work.
- On the website, location is optional. Safari is never asked for GPS, and clock in, clock out, and jobs still work.
- CSV export downloads in the browser, or opens the share sheet on a phone.
- **Preview a test report** shows the hours report on screen. Copy or share it. Email sending waits until Resend is connected.

Location, camera, and the photo picker work best in Expo Go. A development build is only needed later for a store-style install (`npx eas-cli build -p ios --profile crew-dev` or `owner-dev`). Those profiles use expo-dev-client, which is already installed.

## Stack
Expo (React Native, TypeScript) · on-device storage by default · optional Supabase (Postgres with row level security, Auth, Storage, Edge Functions, pg_cron) · optional Resend (email) · EAS Build / TestFlight.

## Layout
- `src/app/` screens (Expo Router). `(crew)` and `(owner)` tab groups.
- `src/lib/` data client, auth, location, photos. `src/lib/local/` is the on-device backend used when Supabase env vars are absent.
- `supabase/functions/_shared/core/` pure logic shared by app and server: time zones, overtime, job costing, geofence, report builder, validation.
- `supabase/functions/send-report/` hourly email job (and the owner's test send). `invite-crew/` owner adds crew. `delete-account/` in-app account deletion (Apple requires it).
- `supabase/migrations/` database tables, security rules, storage, schedule. Used only after you connect Supabase.
- `tests/` unit tests (vitest) and database rule tests (local Postgres).
- `SPEC.md` full build spec. `IMPROVEMENT_LOG.md` what changed in each round. `PRIVACY.md` draft privacy policy and App Store privacy answers. `HOW-TO.md` how to try the apps now, and later how the owner and crew download them.

## Check everything
```bash
npm install --legacy-peer-deps
npm run typecheck
npm test
bash scripts/check.sh
```
`scripts/check.sh` runs typecheck, unit tests, database rule tests (needs Postgres 16 binaries) and an iOS bundle of both apps.

## Go live (needs Noah's accounts; skip this until you want shared online data)
1. Create a Supabase project. Run `supabase/migrations/*.sql` in order (SQL editor or `supabase db push`).
2. Enable pg_cron and pg_net, store the service key in Vault as `service_role_key`, then run the commented `cron.schedule` lines with the project ref filled in: `auto-close-shifts` and `send-report` (end of `0002_storage_cron.sql`) and `trim-old-locations` (end of `0020_trim_old_locations.sql`).
3. In Auth settings: turn on email OTP, turn off public sign-ups (the app uses `shouldCreateUser: false`; crew are added with the Add to crew button).
4. Create a Resend account, verify Noah's domain, then set function secrets: `RESEND_API_KEY`, `REPORT_FROM` (for example `RIGID Reports <reports@noahs-domain.com>`).
5. Deploy functions: `supabase functions deploy send-report invite-crew delete-account`.
6. Copy `.env.example` to `.env` and fill in the project URL and anon key. For an iPhone build that should use the online backend, set those same two names as EAS environment variables, not in git: `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. A build with those values missing still installs and runs standalone. A build with placeholder values stops.
7. In Supabase Auth, add Noah's email as the first user (the first account becomes the owner). He signs in to RIGID Owner with an email code, then adds crew from the Crew tab.
8. In RIGID Owner > Reports, set the report email and tap Send a test report now to confirm email works.
9. For App Review, add one demo crew login with a password in Supabase Auth and put it in the review notes (see PRIVACY.md).
10. Apple Developer Program for Noah's company, change the bundle ids in `app.config.ts`, then `npx eas-cli build -p ios --profile crew` and `--profile owner` (profiles are in `eas.json`; each sets APP_VARIANT and bumps the build number), then `npx eas-cli submit -p ios --profile crew` (and owner) for TestFlight.

## Run against a real backend during development
```bash
cp .env.example .env   # fill in the two Supabase values
npx expo start              # crew app
APP_VARIANT=owner npx expo start
```

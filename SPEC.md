# RIGID Steel & Glass apps: build spec (v1)

Two iPhone apps for RIGID Steel & Glass, built from one codebase and one database.

- **RIGID Crew**: crew members clock in and out, pick the job, add photos and notes.
- **RIGID Owner**: Noah sees hours, labor cost, contract value and profit for each job, manages jobs and crew, and sets up the report email.

A daily or weekly report email goes to the address Noah sets in the owner app.

## 1. Stack

| Part | Choice | Why |
|---|---|---|
| Apps | Expo (React Native, TypeScript) with Expo Router | One codebase gives two App Store apps (`APP_VARIANT=crew` or `owner`). The code is plain files Noah owns, with no per-seat builder fees. |
| Backend | Supabase (Postgres, Auth, Storage, Edge Functions, pg_cron) | Sign-in, database, photo storage and scheduled jobs in one place. Free plan to start. |
| Email | Resend over HTTPS from an Edge Function (any provider works) | Easy to swap. API key lives only on the server. |
| Builds | EAS Build and TestFlight | No Mac needed. Crew installs through TestFlight or the App Store. |

Pure business logic (time math, job costing, overtime, geofence, report building) lives in `supabase/functions/_shared/core/`. It has no dependencies, so both the apps and the Edge Function use the same tested code.

## 2. Roles and access

| Role | Can do |
|---|---|
| `crew` | See active jobs. Clock in and out for themselves. Add photos and notes to their own shifts. See their own hours. Never sees pay rates, contract values or other people's shifts. |
| `owner` | Everything: jobs (create, edit, close), all shifts (view, correct), crew (invite, set role and pay rate, deactivate), settings and reports. |

Postgres row level security enforces this, not only the app. Crew can't edit a shift after it closes; they ask Noah to correct it, and the change is logged.

## 3. Data model

- **profiles**: id (= auth user), full_name, role (`crew`|`owner`), hourly_rate, active, location_consent_at, created_at.
- **jobs**: id, name, client_name, address, lat, lng, geofence_ft (default 300), contract_value, materials_cost, estimated_hours, status (`bid`|`active`|`done`|`invoiced`|`paid`), start_date, due_date, crew_notes (crew can read), owner_notes (owner only), created_at.
- **shifts**: id, user_id, job_id, clock_in_at, clock_out_at, in_lat, in_lng, in_accuracy_m, in_on_site, out_lat, out_lng, out_accuracy_m, out_on_site, break_minutes, break_started_at, pay_rate (saved at clock-in), offline_in, offline_out, note, edited_by, edited_at, edit_reason, created_at. Each user can have at most one open shift, and shifts can't overlap.
- **shift_photos**: id, shift_id, job_id, user_id, storage_path, caption, taken_at.
- **settings** (one row): report_email, report_frequency (`daily`|`weekly`), report_weekday (0 to 6), report_hour (0 to 23, local), timezone (default `America/Denver`), overtime_weekly_hours (default 40), auto_close_hours (default 14), company_name, default_hourly_rate, labor_burden_pct, payroll_locked_before (approved pay weeks), location_keep_days (default 90).
- **job_payments** and **job_expenses**: money in and out per job (owner only). Dates default to today in the company time zone (`company_today()`). A job that has money records or shifts can't be deleted.
- **shift_edits**: history of every owner correction, with the reason (500 characters at most).
- **deleted_shifts**: a copy of every shift the owner deleted, with who, when and why. Deleting goes through `delete_shift(id, reason)`: owner only, reason required, refused in an approved week or when the shift has photos. Nobody can add to, change or erase this list or the correction history from the app.
- **report_runs**: id, period_start, period_end, sent_to, status, error, created_at. This keeps reports from being sent twice.
- **job_assignments**: job_id, user_id. Who Noah put on each job. It sorts the crew's job list; anyone active can still clock in to any active job.

Views: **job_costs** (hours, labor cost, projected profit per job; owner only), **crew_jobs** (active jobs without money or private notes), **app_settings** (time zone, overtime, auto-close and approved-through date for crew), **crew_shift_jobs** (id and name of jobs a crew member worked on, so finished jobs keep their name). Every view is closed to signed-out visitors. Server-only functions (auto-close, location cleanup) can't be called from the app; a test checks every migration for this.

## 4. Screens

### RIGID Crew
1. **Sign in**: email, then the code that's emailed. No passwords.
2. **Location consent** (first run only): plain-language screen. "RIGID saves your location only when you clock in and when you clock out, to confirm you're at the job site. It never tracks you during the day." Buttons: Allow, or Not now (they can still clock in; the shift is marked "no location").
3. **Clock**: pick the job (jobs Noah put them on first), big Clock in button, today's hours so far, an overtime heads-up near the weekly limit, optional weekday clock-in reminder. While clocked in: running timer, job, on-site badge, Add photo, Notes, Break (with a reminder after 30 minutes), Switch job, Clock out (asks first if it's under 2 minutes since clock-in). Clocking in away from the site asks for an optional reason. All times show in the company time zone. Clock out always works, even if Noah closed the job mid-shift.
4. **Clock out summary**: time worked, break minutes, photo count, note, Done.
5. **My week**: this week or last week, shifts, hours, overtime, pay estimate, whether Noah approved last week, and the change history of any shift Noah corrected.
6. **No signal**: clock in, clock out and photos save on the phone and send later; the app opens with no signal using the saved job list. If a saved clock-out is refused (for example Noah already closed the shift), a red card lists it so the worker can tell Noah.

### RIGID Owner
1. **Dashboard**: getting-started checklist until setup is done, projected profit on open jobs, crew hours and labor cost (with this week vs the same point last week), who's on the clock now (tap to clock someone out), today's hours per person, alerts (job over its estimate or past due, someone near or in overtime, shift still open, clock-in off site, last pay week not approved, report email failed).
2. **Jobs**: list with status, due date and the crew on each job. **Job detail**: contract, materials, labor so far, labor left, margin, hours and labor dollars by person, who's on the job, photo log with a full-screen viewer, directions, crew notes. Add or edit a job with a live labor and profit check.
3. **Crew**: weekly hours and overtime, each person's last 4 weeks, approve and lock a pay week, payroll CSV and time detail CSV. Invite someone by email (then share a ready sign-in message), set rate, switch someone off.
4. **Shifts**: shifts that need a look (with the reason), filter by person and job with totals, correct a shift (with a reason), change history, add a missed shift (with an hours preview), delete a shift with a reason, list of deleted shifts. Times can be typed as 7:05 AM, 7am or 19:05. Approved weeks are locked.
5. **Reports**: report email, daily or weekly, day and hour, Send test now, a preview of the last report on screen, company settings (name, overtime, auto clock-out, time zone, how long to keep exact locations).

## 5. Report email

- Sent by the `send-report` Edge Function. pg_cron calls it every hour; it sends only when the settings say a report is due and no run exists for that period.
- **Daily**: yesterday, Monday to Sunday dates in the company time zone. **Weekly**: the last full pay week (Monday to Sunday by default).
- Contents: hours by person (regular and overtime), hours and labor cost by job, every shift (job, in and out times, on-site or not, note), photo links named by caption that expire after 7 days, past-due jobs, jobs due in the next 7 days, shifts the owner deleted (with the reason), total labor dollars, and a CSV of all shifts for payroll (with a column showing any correction). The subject counts how many things need a look.
- If no email is set, nothing is sent and the owner app shows a warning.

## 6. Location and privacy

- Only foreground "when in use" permission. Location is read once at clock in and once at clock out. No background tracking.
- On-site check: distance from the job's pin under geofence_ft plus the reading's accuracy.
- iOS purpose string: "RIGID Crew saves your location when you clock in and out to confirm you're at the job site."
- Exact coordinates on finished shifts are erased after location_keep_days (default 90, 30 to 730); the on-site yes or no stays.
- Each person's consent time is saved in their profile. Noah should also get written consent from each worker as part of onboarding.

## 7. Launch checklist (Noah or Tanner)

1. Noah's report email address, crew names and emails, pay rates, and a list of active jobs with addresses and contract values.
2. Supabase project (free plan), then run `supabase/migrations` and deploy `send-report`.
3. An email sending account (for example Resend) with a verified sending domain, for example `reports@rigidsteelandglass.com`.
4. Apple Developer Program ($99/yr). As a company this needs a D-U-N-S number, an email on his own domain, and his website.
5. EAS builds of both variants, TestFlight for the crew, then App Store review.

## 8. Not in v1

Payroll provider sync (Gusto, QuickBooks; CSV exports cover this for now), invoicing, scheduling, push alerts to the owner, Android release.

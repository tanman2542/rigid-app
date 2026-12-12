# Privacy policy (draft for Noah to review)

_Draft only. Noah should read it, fill the blanks and post it on his website before App Store submission. This is not legal advice._

**RIGID Steel & Glass ("we")** runs the RIGID Crew and RIGID Owner apps for our employees and contractors.

## What we collect
- **Name, email and pay rate**: entered by the owner to set up your account.
- **Work hours**: when you clock in and out, breaks, and the job you pick.
- **Location at clock in and clock out only**: one reading at each of those two moments, to confirm you were at the job site. The app does not track your location at any other time. You can turn location off in iPhone Settings; you can still clock in.
- **Photos, captions and notes** you choose to add to a shift. Without signal, photos wait on your phone and upload later. You can remove a photo you took within 24 hours. A note you are typing is kept on your phone until you clock out, then sent with the shift.
- **Reminders**: if you allow notifications, the app sets reminders on your phone to clock out, and, only if you turn it on, a weekday reminder to clock in. They are made on the phone and your choice is saved only on the phone; nothing about them is sent to us.
- **Corrections and job assignments**: if the owner changes one of your shifts, we keep a record of what changed and why, and you can see it in My week. If the owner deletes one of your shifts, a copy is kept with the reason, and it is listed in the owner's report. The owner can mark which jobs you're on, which only changes the order of your job list.

## How we use it
To pay you, to check hours and job costs, and to keep job records. If you clock in away from the job site, the app asks for an optional reason, which the owner sees. Reports with this information are emailed to the owner.

## Who can see it
Only the owner. Each crew member sees only their own shifts, the change history of those shifts, and the names of jobs they worked on. We don't sell your information or use it for ads. Service providers that store or send it for us: Supabase (database and storage), Resend (email), Apple (app delivery).

## How long we keep it
Work hours are kept as long as payroll and tax rules require (blank: ___ years). Photo links in emails expire after 7 days. Exact GPS points from clock in and out are erased after 90 days (the owner can set 30 to 730 days); after that only whether you were on site is kept.

## Deleting your account
In RIGID Crew, open My week > Delete my account (owners: Reports > Delete my account). Your login and name are removed. If you are still clocked in, that shift ends at that moment. Past hours stay, without your name, for payroll records.

## Contact
Blank: Noah's business email and phone.

---

## App Store privacy answers (for App Store Connect)
- Data linked to the user: Name, Email address, Precise location (clock in/out only, erased after 90 days by default), Photos, Other user content (notes), Other data (work hours).
- Used for: App functionality. Not used for tracking or advertising. No third-party advertising.
- Owner app location text: "RIGID Owner uses your location only when you tap Set pin here, to save a job site location." No location is stored except the job pin.
- Notifications are local reminders only (no push server), so no device token is collected.
- Location purpose string shown to crew: "RIGID Crew records your location only at the moment you clock in or out, to confirm you are at the job site. It does not track you during the day."
- Crew camera: "RIGID Crew uses the camera so you can attach a job site photo to your shift. Noah can see it. It is not posted publicly."
- Crew photos: "RIGID Crew lets you choose a job site photo already on this iPhone to attach to your shift."
- Owner camera: "RIGID Owner uses the camera so you can add a photo to a job. Photos stay in the app for you and are not posted publicly."
- Owner photos: "RIGID Owner lets you choose a photo already on this iPhone to attach to a job."
- The apps do not ask to use the microphone. The iPhone build does not turn on remote push. Reminders stay on the phone.
- App Review note: the reviewer can't read an emailed code. Create a demo crew account with a password (Supabase dashboard > Authentication > Add user, with password), a demo job, and give the reviewer that email and password. The app's Sign in with a password button is for this. Use a separate demo owner account for the Owner app.

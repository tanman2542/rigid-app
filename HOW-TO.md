# How to try and use the RIGID apps

Two apps. **RIGID Owner** is for the owner. **RIGID Crew** is for everyone who clocks in.

## Try it right now (no accounts)

You do not need Supabase, email, or TestFlight for a first look.

1. On a computer with Node, open this project folder.
2. Run `npm install --legacy-peer-deps`.
3. Run `npx expo start` for RIGID Crew. Press `w` to open it in the browser, or scan the QR code with the free Expo Go app.
4. Tap a sample name. For Crew, tap **Alex Rivera** or **Jordan Hale**. No email code.
5. For the owner app, stop that run and start `APP_VARIANT=owner npx expo start`. Tap **Noah**.

Sample jobs and last week's hours are already loaded. Use **Start over with sample data** on the sign-in screen if you want a fresh copy.

Crew and Owner stay two separate apps. A punch in one does not appear in the other until online accounts are connected.

## iPhone Safari (Add to Home Screen)

When the two websites are up:

1. Open the **RIGID Crew** site in Safari. Tap a sample crew name and try clock in.
2. Open the **RIGID Owner** site in Safari. Tap **Noah**.
3. To keep an icon on the Home Screen: Safari Share, then **Add to Home Screen**. The Crew icon says RIGID Crew. The Owner icon says RIGID Owner.
4. The website does not ask for location. Clock in, clock out, and jobs still work.

There is no button that turns Crew into Owner.

## Download later (TestFlight)

When the apps are in TestFlight:

1. On the iPhone, install the free **TestFlight** app from the App Store.
2. Open the invite email on that same iPhone and tap **View in TestFlight**.
3. Tap **Install** next to the app with your name. The owner installs **RIGID Owner**. Crew install **RIGID Crew**.
4. Open the app. If the iPhone asks about notifications, allow them. Those are reminders on the phone only.

Until online accounts are connected, sign-in is still a tap on a name. After they are connected, a normal sign-in emails a code. There is no password for that path.

## Owner, first time

1. Open **RIGID Owner**. Tap **Noah** (standalone) or type your email and tap **Email me a code** (online).
2. If you used email, open the code email and type the code. Spaces are fine.
3. On the dashboard, tap each open line under **Getting started**:
   - **Reports**: type the email that should get the hours report. In standalone mode, tap **Preview a test report** and read it on screen. Online, tap **Send a test report now** and check that inbox.
   - **Jobs**: add the job, the address, and the price.
   - Open that job, stand on the site, and tap **Set pin here**. Allow location when asked. It is used for that pin, not to track you.
   - **Crew**: add each person with their name, email, and pay rate. Tap **Text them how to sign in** and send that text. They use the same email you typed.
4. After that, the tabs are Dashboard, Jobs, Shifts, Crew, and Reports.

Online, the hours email arrives on the schedule you set under Reports. It has hours, notes, and links to photos. Standalone, use Preview and Share on the Reports screen.

## Crew, each day

1. Open **RIGID Crew**. Standalone: tap your name. Online, the first time: type your email and the code from the email.
2. Allow location when asked. It is saved only when you clock in and clock out, not during the day.
3. Pick the job and tap Clock in. Allow location when asked. It is saved only then and at clock out, not all day.
4. Tap Start break for lunch, then End break. Tap Clock out when you leave. Add a photo if the work should be seen.
5. No signal is fine. The punch stays on this phone and sends when you have service. Do not delete the app until it sends.

**My week** shows your hours. Estimated pay is before taxes.

## If something is wrong

- **No code.** Wait until the button says **Send a new code**, then tap it. Check spam. Standalone sign-in does not send a code.
- **That email is not on the crew list.** The owner adds you on the Crew tab, with this exact email.
- **This app is for the owner.** You opened RIGID Owner. Clock in with RIGID Crew.
- **Forgot to clock out.** Clock out and say when you really stopped. The owner can also fix the time on Shifts.
- **Location is off.** Punches still save. They are marked location unknown.
- **A punch says it was not saved.** Tell the owner. The reason stays on the clock screen until you dismiss it.
- **Camera will not open.** Clock in and hours still work. Try From library, or a phone instead of the browser.

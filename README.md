This is a new [**React Native**](https://reactnative.dev) project, bootstrapped using [`@react-native-community/cli`](https://github.com/react-native-community/cli).

# Getting Started

> **Note**: Make sure you have completed the [Set Up Your Environment](https://reactnative.dev/docs/set-up-your-environment) guide before proceeding.

## Step 1: Start Metro

First, you will need to run **Metro**, the JavaScript build tool for React Native.

To start the Metro dev server, run the following command from the root of your React Native project:

```sh
# Using npm
npm start

# OR using Yarn
yarn start
```

## Step 2: Build and run your app

With Metro running, open a new terminal window/pane from the root of your React Native project, and use one of the following commands to build and run your Android or iOS app:

### Android

```sh
# Using npm
npm run android

# OR using Yarn
yarn android
```

### iOS

For iOS, remember to install CocoaPods dependencies (this only needs to be run on first clone or after updating native deps).

The first time you create a new project, run the Ruby bundler to install CocoaPods itself:

```sh
bundle install
```

Then, and every time you update your native dependencies, run:

```sh
bundle exec pod install
```

For more information, please visit [CocoaPods Getting Started guide](https://guides.cocoapods.org/using/getting-started.html).

```sh
# Using npm
npm run ios

# OR using Yarn
yarn ios
```

If everything is set up correctly, you should see your new app running in the Android Emulator, iOS Simulator, or your connected device.

This is one way to run your app — you can also build it directly from Android Studio or Xcode.

## Step 3: Modify your app

Now that you have successfully run the app, let's make changes!

Open `App.tsx` in your text editor of choice and make some changes. When you save, your app will automatically update and reflect these changes — this is powered by [Fast Refresh](https://reactnative.dev/docs/fast-refresh).

When you want to forcefully reload, for example to reset the state of your app, you can perform a full reload:

- **Android**: Press the <kbd>R</kbd> key twice or select **"Reload"** from the **Dev Menu**, accessed via <kbd>Ctrl</kbd> + <kbd>M</kbd> (Windows/Linux) or <kbd>Cmd ⌘</kbd> + <kbd>M</kbd> (macOS).
- **iOS**: Press <kbd>R</kbd> in iOS Simulator.

## Congratulations! :tada:

You've successfully run and modified your React Native App. :partying_face:

### Now what?

- If you want to add this new React Native code to an existing application, check out the [Integration guide](https://reactnative.dev/docs/integration-with-existing-apps).
- If you're curious to learn more about React Native, check out the [docs](https://reactnative.dev/docs/getting-started).

# Troubleshooting

If you're having issues getting the above steps to work, see the [Troubleshooting](https://reactnative.dev/docs/troubleshooting) page.

# Learn More

To learn more about React Native, take a look at the following resources:

- [React Native Website](https://reactnative.dev) - learn more about React Native.
- [Getting Started](https://reactnative.dev/docs/environment-setup) - an **overview** of React Native and how setup your environment.
- [Learn the Basics](https://reactnative.dev/docs/getting-started) - a **guided tour** of the React Native **basics**.
- [Blog](https://reactnative.dev/blog) - read the latest official React Native **Blog** posts.
- [`@facebook/react-native`](https://github.com/facebook/react-native) - the Open Source; GitHub **repository** for React Native.

# Website backend and database

The website (`web/`) talks to the API in `api/`, which Vercel runs as serverless functions.

| Route | What it does |
| --- | --- |
| `POST /api/auth` | Client sign up, log in (password or one-time code), log out, forgot password and reset |
| `GET/PATCH /api/me` | Profile, delivery instructions, saved addresses |
| `GET/POST/PATCH /api/bookings` | The client's bookings: book, cancel, rate |
| `GET/POST /api/tickets` | Support requests |
| `/api/admin/login`, `me`, `logout` | Admin sign-in |
| `GET/POST/PATCH/DELETE /api/admin/bookings` | All bookings: create (for a client or a walk-in), accept a new booking (or accept a cancelled one again), edit before pickup, assign a driver, next status, final fare from the distance, mark paid / not paid, cancel with a reason the client sees (not once paid), delete when finished. Bookings TAC creates start accepted |
| `GET/POST/PATCH/DELETE /api/admin/clients` | Client accounts: add, view, edit, reset password (signs them out), delete |
| `GET/PATCH/DELETE /api/admin/tickets` | Support requests: reply, close or reopen, delete |
| `GET/POST/PATCH/DELETE /api/admin/drivers` | Add, edit and remove drivers |

**Database: Supabase (Postgres).** In the Vercel project, open **Storage**, connect
**Supabase** to the project (Production), and redeploy. That adds `POSTGRES_URL`. Without
the integration, add the Supabase connection string yourself as `POSTGRES_URL`:
Supabase → **Connect** → Transaction pooler, port 6543, with your database password.
The tables are created automatically on first use, with Row Level Security turned on so
Supabase's public REST API can't read them. The server uses the `pg` driver from
`api/package.json`, which Vercel installs. `DATABASE_URL` and Neon also work.

**Other settings** (Vercel → Settings → Environment Variables): `ADMIN_EMAIL`,
`ADMIN_PASSWORD_HASH` and `SESSION_SECRET`. To set them, run `node scripts/setup-admin-on-vercel.js`.

The admin can change the password in the panel (**Settings** under their name → Change password).
The new one is stored in the database (`settings` table) and signs out other admin
sessions. It applies only while `ADMIN_PASSWORD_HASH` is unchanged, so running the setup
script again (and redeploying) is the way back in after a forgotten password.

**SMS to clients (MSG91):** when TAC accepts a booking, assigns a driver, picks it up,
delivers it or cancels it, the client gets an SMS, if their account has an Indian mobile number.
It is off until these Vercel environment variables are set (Production), then redeploy:

| Variable | Value |
| --- | --- |
| `MSG91_AUTH_KEY` | MSG91 → API → Auth key |
| `MSG91_TEMPLATE_ACCEPTED` | MSG91 template id for "accepted" (below) |
| `MSG91_TEMPLATE_DRIVER` | … "driver assigned" |
| `MSG91_TEMPLATE_PICKED` | … "picked up" |
| `MSG91_TEMPLATE_DELIVERED` | … "delivered" |
| `MSG91_TEMPLATE_CANCELLED` | … "cancelled" |
| `MSG91_TEMPLATE_RESET` | … "password reset code" (clients' Forgot password) |
| `MSG91_TEMPLATE_LOGIN` | … "log-in code" (clients' Log in with OTP) |

A message whose template id is missing is skipped. Register each text on the DLT portal
(with `{#var#}` for each `##name##`), then add it in MSG91 → SMS → Templates with the
DLT template id, using exactly these variable names:

- accepted: `TAC Logistics: Your booking ##id## is accepted. Pickup: ##when##.`
- driver: `TAC Logistics: Driver ##driver## (##phone##) will pick up your booking ##id##.`
- picked: `TAC Logistics: Your booking ##id## has been picked up and is on the way to ##to##.`
- delivered: `TAC Logistics: Your booking ##id## has been delivered. Thank you for choosing TAC.`
- cancelled: `TAC Logistics: Your booking ##id## was cancelled by TAC. Reason: ##reason##.`
- reset: `TAC Logistics: ##otp## is your TAC password reset code. It is valid for 10 minutes. Do not share it.`
- login: `TAC Logistics: ##otp## is your TAC log-in code. It is valid for 10 minutes. Do not share it.`

**Forgot password (clients):** Log in → Forgot password? sends a 6-digit code to the account's
email (through Resend) and/or mobile (MSG91 `reset` template), whichever is set up and on the
account. It works for 10 minutes and 5 tries, can be sent once a minute, and setting the new
password signs out the client's other sessions. The answer is the same whether or not an account
exists. With neither set up, the page says to contact TAC (Admin → Clients can reset it).

**Log in with OTP (clients):** the same kind of 6-digit code, by email and/or SMS (`login` template),
logs the client in without the password. Same limits as the reset code; a log-in code can't reset
the password and a reset code can't log in.

**Email (Brevo, free, or Resend):** log-in and reset codes are emailed when these are set in Vercel
(Production), then redeploy:

| Variable | Value |
| --- | --- |
| `BREVO_API_KEY` | Brevo → SMTP & API → API keys (free plan, no domain needed), **or** |
| `RESEND_API_KEY` | Resend → API Keys (needs your own verified domain) |
| `EMAIL_FROM` | e.g. `TAC Logistics <you@gmail.com>`: a sender verified in Brevo (or an address on your Resend domain) |

Brevo is used when its key is set. Check it in Settings → Email to clients → Send test email (owners).

Each variable is cut to 30 characters. Check the setup in the admin panel: Settings → SMS to
clients → Send test SMS (owners). Sending uses `https://control.msg91.com/api/v5/flow`
(`MSG91_API_URL` overrides it).

**Staff accounts:** the owner (`ADMIN_EMAIL`) adds staff under Settings → Staff (`staff` table,
`/api/admin/staff`). Staff sign in on the same page with their email. Role **Staff** handles the
daily work; deleting records, undoing payments, Reports and managing staff are for role
**Owner** (checked on the server). Booking history entries record who made each change
(shown in the admin panel only). The API now uses 12 Vercel functions, the Hobby plan limit.

**Prices:** owners change each vehicle's fixed charge and per-km rate, and the loading help fee, in
Settings → Prices (stored in `settings`, key `rates`; defaults in `api/_lib/catalog.js`). `GET /api/auth`
returns the current prices for the booking form and Terms page. Each booking stores the prices from when it
was made (`rate_base`, `rate_per_km`, `rate_help`), so a price change never changes an existing booking's fare
(changing a booking's vehicle takes the current prices).

**Driver app:** `web/driver.html`. On the Drivers page, TAC sets a driver's app password (or turns
access off); the driver logs in with their phone number (any form) and that password (`POST /api/auth`
`driverLogin`, cookie `tac_driver`). They see their current trip (pickup and drop with map links, client
name and call button, goods, notes, the fare to collect) and move it on: picked up, stops on the way
(main-road cities between pickup and drop), reached city, reached center, out for delivery, delivered.
The big button needs two taps. `GET/PATCH /api/bookings?as=driver` use the same rules as the admin panel
(`api/_lib/tripActions.js`), so the client gets the same SMS and journey; the admin history shows
"Name (driver)". A new password or turning access off signs the driver out.

**Cities and areas:** owners edit the served cities, their areas and the road order in Settings → Cities
(`settings` key `places`; defaults in `api/_lib/places.js`; returned by `GET /api/auth`). The client's booking
form and the admin's New booking form offer them as City / Area dropdowns ("Other" for anything else). Cities
marked "On the main road" give the stops between pickup and drop, in list order. Settings is split into tabs
(Password, Prices, Staff, Cities, Business, SMS & email, Test data); staff see only Password.

**Receipts (PDF):** `web/receipt.html?id=TAC-B…` shows an invoice (fare set, not paid) or a receipt (paid)
for a booking: charges from the booking's prices and distance, with any difference from the final fare as a
discount or other charges. Clients open it from the shipment ("Download receipt"), staff from the booking
panel; "Download PDF" uses the browser's Save as PDF. The business name, address, phone, email and GSTIN on
it are set in Settings → Business details (owners; `settings` key `business`, also returned by `GET /api/auth`).

**Going live:** Settings → Delete test data (owners, type DELETE) removes all bookings, support
requests and the 6 sample drivers, and resets the other drivers' trip counts. Client accounts, staff
and settings stay. The sample drivers are not added again after that.

**Locally**, without `DATABASE_URL`, the API uses Node's built-in SQLite in `.data/tac.db`
(git-ignored). `npm test` runs the API tests on an in-memory database.

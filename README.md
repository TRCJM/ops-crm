# Ops CRM — Moving & Commercial Cleaning

CRM, dispatch board, field-crew PWA, client portal and automations on Next.js + Firebase.
Spec: [`SPEC.md`](SPEC.md) · implementation notes: [`CLAUDE.md`](CLAUDE.md).

| Area | What's there |
|---|---|
| Dispatcher board (`/board`) | Crew-column timeline, drag & drop scheduling/reassignment, resize duration, greyed-out unavailable time, urgency-sorted Unassigned drawer, global search, date switcher, quick-create client/job, job panel with **live Net Profit & Margin**, quote/invoice editor → QuickBooks |
| SMS (`/board/inbox`) | Automated receptionist (quote → service → timeline → Unassigned job + dispatch alert), live takeover, two-way messaging; Twilio **or** Quo via `SMS_PROVIDER` |
| Crew PWA (`/crew`) | Installable, offline cache + queued photo uploads; pre-trip inspection + start/end odometer; safety gate → GPS arrival → labor clock; collapsible checklists with per-item photo enforcement; signature capture; weekly availability (locks Thu 11 PM Pacific) |
| Client portal (`/portal`) | Magic-link sign-in, unpaid balance banner + pay link, invoices, upcoming/past jobs, persistent **Request New Service** |
| Automations (Cloud Functions) | Sign-off email now (before 6 PM PT) or 8 AM next day; 1-hour review SMS (4–5 → Google review link, 1–3 → apology + At-Risk flag + alert); labor/mileage/overhead costing; Google Routes mileage; QBO invoice on approval + payment webhook → Paid |

## Run locally (no cloud account needed)
Requires Node 22 and Java 21+.
```bash
npm install
npm run emulators            # terminal 1
npm run seed                 # terminal 2 — demo data
npm run dev                  # http://localhost:3000
```
Logins (password `password123`): `admin@demo.test`, `dispatch@demo.test`, `crew1@demo.test`…`crew3@demo.test`.
Client portal: `alice@demo.test` — the magic link appears in the emulator UI (http://localhost:4000/auth).

Simulate an inbound text:
```bash
curl -X POST http://127.0.0.1:5001/demo-ops-crm/us-central1/smsInbound -d From=+15557654321 -d Body=hi
```

## Deploy (Google Cloud Shell → `ops-crm-prod-d673f`)
Before the first deploy (Firebase console): **Blaze** plan; Firestore and Storage created; Auth providers **Email/Password** and **Email link** on; Trigger Email extension on the `mail` collection.

Open https://shell.cloud.google.com (signed in as the project owner) and paste:
```bash
git clone https://github.com/TRCJM/ops-crm && cd ops-crm && bash scripts/cloudshell-deploy.sh
```
To redeploy later: `cd ~/ops-crm && git pull && bash scripts/cloudshell-deploy.sh`.

The script installs Node 22 and creates any missing function secret with the placeholder `UNSET`; the app treats `UNSET` as "not configured" and skips that integration. To add a real key, replace its placeholder, then run the script again:
```bash
printf '%s' 'YOUR_VALUE' | gcloud secrets versions add QUO_API_KEY --data-file=-
```
Secrets: `QUO_API_KEY`, `QUO_WEBHOOK_SECRET`, `QBO_CLIENT_ID`, `QBO_CLIENT_SECRET`, `QBO_WEBHOOK_VERIFIER`, `MAPS_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`.
Non-secret settings (including `SMS_FROM_NUMBER`) are in `functions/.env`; the public web config is in `apps/web/.env.production`.

### Optional: auto-deploy from GitHub
Every push to `main` runs tests (`.github/workflows/ci-deploy.yml`). Deploy is skipped unless the repo secret **`FIREBASE_SERVICE_ACCOUNT`** is set:
a service-account JSON key (Google Cloud console → IAM → Service accounts) with roles Firebase Admin, Cloud Functions Admin, Service Account User,
Secret Manager Viewer, Cloud Scheduler Admin, Cloud Tasks Admin, Artifact Registry Administrator, API Keys Viewer, Cloud Run Admin.

After the first successful deploy:
- App: https://ops-crm-prod-d673f.web.app — open `/setup` once to create the first admin, then **Settings** (business name, review link, Portal base URL = the app URL, **Connect QuickBooks**).
- Quo webhook (message.received): `https://us-central1-ops-crm-prod-d673f.cloudfunctions.net/smsInbound`
- QuickBooks webhook (Payment, Invoice) and redirect URI: `…/qboWebhook` and `…/qboCallback` on the same base URL.
- Maps key: enable **Routes API** and **Geocoding API**.

## Tests
```bash
npm test             # 23 unit tests: time rules (DST), costing, SMS flow, review gate
npm run test:rules   # 13 Firestore security-rules tests
```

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

## Deploy to `ops-crm-prod`
1. Create the Firebase project, upgrade to **Blaze**, enable Firestore, Storage, and Auth providers **Email/Password** + **Email link**. Add your domain to Auth → Authorized domains.
2. Register a Web app; put its config in `apps/web/.env.production.local` (see `.env.example`).
3. `cp functions/.env.example functions/.env` and fill it in. Set secrets:
   `firebase functions:secrets:set TWILIO_ACCOUNT_SID` (and `TWILIO_AUTH_TOKEN` or `QUO_API_KEY`/`QUO_WEBHOOK_SECRET`, `QBO_CLIENT_ID`, `QBO_CLIENT_SECRET`, `QBO_WEBHOOK_VERIFIER`, `MAPS_API_KEY`).
4. Install the **Trigger Email** extension pointed at the `mail` collection (SMTP credentials).
5. `firebase deploy` (rules, indexes, functions, hosting).
6. Open `/setup` to create the first admin, then Settings → business info, review link, **Connect QuickBooks**.
7. Point your SMS provider's inbound webhook at `…/smsInbound`, and QBO webhooks (Payment, Invoice) at `…/qboWebhook`.
8. Maps: enable **Routes API** and **Geocoding API** on the key.

## Tests
```bash
npm test             # 23 unit tests: time rules (DST), costing, SMS flow, review gate
npm run test:rules   # 13 Firestore security-rules tests
```

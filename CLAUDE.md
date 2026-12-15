# CLAUDE.md — Ops CRM (Moving & Commercial Cleaning)

The product spec is in `SPEC.md` (the original master build specification). This file records how it was implemented.

## Layout
- `packages/shared` — Firestore types (field names match SPEC.md) and **pure business logic** with unit tests:
  `time.ts` (Pacific-time rules: 6 PM sign-off cutoff, 8 AM follow-up, Thursday 11 PM availability lock),
  `costing.ts` (labor/mileage/overhead/profit), `smsFlow.ts` (SMS receptionist + review-gate state machine), `checklist.ts`.
- `apps/web` — Next.js (App Router, static export, Tailwind v4, @dnd-kit). All pages are client components talking to Firebase.
  Routes: `/board/*` dispatch, `/admin/*` admin, `/crew/*` field PWA, `/portal` client portal, `/sign-off?t=` public sign-off.
  Dynamic pages use query strings (`/crew/job?id=`) because of static export.
- `functions` — Cloud Functions v2, bundled with esbuild (shared code inlined) into `functions/lib`.
- `firestore.rules`, `storage.rules`, `firestore.indexes.json`; rules tests in `tests/rules`.

## Deliberate deviations from SPEC.md (security)
- Roles are **custom claims** (`role`, `clientId`) mirrored from `Users` by `syncClaims`; clients get claims via `claimPortalAccess` after magic-link sign-in (matched by verified email on `Clients.Email`).
- `Hourly_Wage` lives in `Users/{uid}/Private/comp` (Admin + self only).
- Job cost fields live in `Job_Costing/{jobId}` (Admin/Dispatcher only; dispatcher may only write `Total_Materials_Cost`). `recalcCosting` in `functions/src/costing.ts` owns the rest. Labor shows the estimate until `Labor_End_Time` exists.
- Extra fields: `Jobs.Safety_Acknowledged_At`, `Completed_At`, `Client_Name`/`Location_Address` (denormalized), `Requested_Via`; `Availability.Week_Start` (string copy for rules); collections `Dispatch_Alerts`, `Sign_Off_Tokens`, `mail`, `Integrations` (QBO tokens; no client access).
- "PST" is implemented as `America/Los_Angeles` (DST-aware).
- Email goes through the `mail` collection (Firebase "Trigger Email" extension format).
- Delayed work uses Cloud Tasks (`signOffEmailTask`, `reviewRequestTask`).

## Commands
```
npm install
npm test                 # shared logic unit tests
npm run test:rules       # Firestore rules tests (starts the Firestore emulator)
npm run emulators        # full local stack (auth, firestore, storage, functions, tasks)
npm run seed             # demo data (resets the emulator DB) — logins in scripts/seed.ts
npm run dev              # web on :3000 using apps/web/.env.development (emulators)
npm run build -w functions && npm run build -w apps/web
```

## Conventions
- Put business rules in `packages/shared` with a test, then call them from web and functions.
- Every new collection needs a rule in `firestore.rules` and a test in `tests/rules`.
- Never trust the client for money: revenue/labor/mileage/overhead are computed server-side.

# CLAUDE.md — Custom CRM & Operations Board (Moving & Commercial Cleaning)

## 1. Mission & Architecture Overview
Build an end-to-end CRM, dispatch operations board, mobile field crew Progressive Web App (PWA), client self-service portal, and automation backend for **Moving** and **Commercial Cleaning** businesses.

### Core Stack
- **Frontend (Web + Mobile PWA + Client Portal):** React / Next.js (App Router), TypeScript, Tailwind CSS, `@dnd-kit` (for drag-and-drop timeline scheduling), PWA manifest + service worker for installability and offline resilience.
- **Backend & Database:** Firebase (Firestore NoSQL, Firebase Authentication including Email Magic Links, Cloud Functions for Firebase in Node.js/TypeScript, Cloud Storage for photos/signatures).
- **External Integrations & APIs:**
  - **Google Maps Platform:** Places/Geocoding, Routes/Distance Matrix API (travel time + automated per-job point-to-point mileage for moving jobs).
  - **Quo / Twilio:** Inbound SMS webhook, automated lead qualification flow, two-way messaging, and 1-hour post-job SMS review gate.
  - **QuickBooks Online (QBO) API:** Invoice creation on quote approval, payment status webhook sync, and invoice/payment links.

---

## 2. User Roles & Access Control
Three primary roles exist in `Users`:
1. `Admin`: Full read/write access across all collections, financial margins, user wages, system settings, and overhead rules.
2. `Dispatcher`: Access to operations board, urgency drawer, Quo SMS inbox, job creation/editing, lump-sum material costs, and the real-time Job Costing & profit panel.
3. `Field_Crew`: Mobile PWA access to assigned jobs, pre-job safety brief, GPS arrival stamp, collapsible checklists, completion photos, digital signature capture, and `Daily_Logs` shift inspections/odometer logging. No access to profit margins or other workers' hourly wages.

External customers access the **Client Portal** via Firebase Magic Link authentication scoped strictly to their own `Client_ID`, `Locations`, `Jobs`, and `Financials`.

---

## 3. Firestore Database Schema

### `Users`
- `uid` (String — matches Firebase Auth UID)
- `Full_Name` (String)
- `Email` (String)
- `Phone_Number` (String)
- `Role` (String: `"Admin"` | `"Dispatcher"` | `"Field_Crew"`)
- `Hourly_Wage` (Number)
- `Active` (Boolean)
- **Subcollection `Availability`:**
  - `Week_Start_Date` (Timestamp — Monday of schedule week)
  - `Day_Of_Week` (String: `"Mon"`..`"Sun"`)
  - `Start_Time` (String — e.g. `"08:00"`)
  - `End_Time` (String — e.g. `"17:00"`)
  - `Is_Available` (Boolean)
  - `Locked_At` (Timestamp — weekly lock enforced Thursdays at 11:00 PM PST for the upcoming week; future weeks remain editable)

### `Clients`
- `Full_Name` (String)
- `Phone_Number` (String — E.164 format for Quo/Twilio matching)
- `Email` (String)
- `Company_Name` (String)
- `Lead_Source` (String — e.g. `"Quo SMS"`, `"Phone"`, `"Referral"`, `"Portal"`)
- `QuickBooks_Customer_ID` (String | null)
- `Created_At` (Timestamp)

### `Locations`
- `Client_ID` (Reference -> `Clients`)
- `Label` (String — e.g. `"Origin"`, `"Destination"`, `"HQ"`, `"Site B"`)
- `Full_Address` (String)
- `Coordinates` (GeoPoint)
- `Access_Notes` (String — gate codes, freight elevator rules, parking instructions)

### `Jobs`
- `Client_ID` (Reference -> `Clients`)
- `Location_ID` (Reference -> `Locations`)
- `Destination_Location_ID` (Reference -> `Locations` | null — used for moving jobs to compute route distance)
- `Service_Type` (String: `"Moving"` | `"Commercial Cleaning"`)
- `Assigned_Crew` (Array of References -> `Users`)
- `Scheduled_Date` (String — `YYYY-MM-DD`)
- `Arrival_Window_Start` (Timestamp)
- `Arrival_Window_End` (Timestamp)
- `Estimated_Duration_Hours` (Number)
- `Status` (String: `"Unassigned"` | `"Scheduled"` | `"En Route"` | `"In Progress"` | `"Completed"`)
- `Requested_Timeline` (Timestamp — used to sort Unassigned Jobs Drawer by urgency)
- `Requires_Detailed_Photos` (Boolean — default `false`)
- `Job_Notes` (String)
- `Checklist` (Array of Objects or Structured Strings supporting collapsible section headers/accordions, task text, `completed` boolean, and optional `requires_photo` boolean)
- `Completion_Photos` (Array of Strings — Cloud Storage URLs)
- `Client_Signature_URL` (String | null)
- `Signed_At` (Timestamp | null)
- `Follow_Up_Signature_Sent_At` (Timestamp | null)
- `GPS_Arrival_Stamp` (Map: `{ coordinates: GeoPoint, timestamp: Timestamp }`)
- `Labor_Start_Time` (Timestamp | null)
- `Labor_End_Time` (Timestamp | null)
- `Total_Labor_Cost` (Number — default `0`)
- `Total_Materials_Cost` (Number — lump-sum input by Dispatch, default `0`)
- `Calculated_Miles` (Number — auto-computed via Google Maps API for moving/route legs)
- `Mileage_Cost` (Number)
- `Overhead_Cost` (Number)
- `Review_Gate_Triggered_At` (Timestamp | null)
- `Review_Rating` (Number | null)
- `At_Risk_Flag` (Boolean — default `false`, set if rating is 1–3)

### `Financials`
- `Client_ID` (Reference -> `Clients`)
- `Job_ID` (Reference -> `Jobs`)
- `Status` (String: `"Draft"` | `"Approved"` | `"Unpaid"` | `"Paid"`)
- `Line_Items` (Array of Maps: `{ description: string, quantity: number, unitPrice: number }`)
- `Total_Amount` (Number)
- `Deposit_Paid` (Number)
- `Balance_Due` (Number)
- `Due_Date` (Timestamp)
- `QuickBooks_Invoice_ID` (String | null)
- `QuickBooks_Payment_Link` (String | null)

### `Checklist_Templates`
- `Template_Name` (String)
- `Service_Type` (String: `"Moving"` | `"Commercial Cleaning"`)
- `Sections` (Array of Maps: `{ sectionTitle: string, items: Array<{ label: string, requiresPhoto: boolean }> }`)

### `Daily_Logs`
- `Driver_ID` (Reference -> `Users`)
- `Date` (String — `YYYY-MM-DD`)
- `Truck_ID` (String)
- `Start_Odometer` (Number)
- `End_Odometer` (Number | null)
- `Pre_Trip_Inspection_Passed` (Boolean)
- `Inspection_Checklist` (Array of Maps: `{ item: string, passed: boolean }`)
- `Inspection_Notes` (String)
- `Inspection_Photo_URLs` (Array of Strings)
- `Shift_Started_At` (Timestamp)
- `Shift_Ended_At` (Timestamp | null)

### `SMS_Threads` (Recommended for Quo/Twilio Inbox & Automation State)
- `Client_ID` (Reference -> `Clients` | null)
- `Job_ID` (Reference -> `Jobs` | null)
- `Phone_Number` (String)
- `Qualification_Stage` (String: `"AWAITING_QUOTE_NEED"` | `"AWAITING_SERVICE_TYPE"` | `"AWAITING_TIMELINE"` | `"DISPATCH_HANDOFF"` | `"REVIEW_RATING_PENDING"` | `"REVIEW_FEEDBACK_PENDING"` | `"COMPLETED"`)
- `Collected_Info` (Map: `{ wantsQuote?: boolean, serviceType?: string, timeline?: string }`)
- `Last_Message_At` (Timestamp)
- `Unread_By_Dispatch` (Boolean)

---

## 4. Core Functional Workflows

### A. Lead Generation & Automated SMS Receptionist (Quo/Twilio)
- Inbound calls route through Quo Auto-Attendant.
- Inbound SMS hits a Cloud Function webhook:
  1. Looks up `Phone_Number` in `Clients` and checks open `SMS_Threads`.
  2. For new quote leads, runs a guided qualification flow: asks if they need a quote, asks for service type (`"Moving"` or `"Commercial Cleaning"`) and desired timeline, creates/updates `Clients` and an `"Unassigned"` `Jobs` record, and flags Dispatch for live takeover.

### B. Dispatcher Board (Desktop Web)
- **Top Bar:** Global search, date switcher (previous/next day + calendar picker), and quick-create actions.
- **Vertical Timeline Grid:** Crew members as columns, time increments as rows, with drag-and-drop job scheduling and resizing/reassignment.
- **Availability Enforcement:** Crews submit weekly schedules; every **Thursday at 11:00 PM PST**, the upcoming week's availability locks while future weeks remain editable. Unavailable time blocks render visually disabled/grayed out on the timeline.
- **Unassigned Jobs Drawer:** Collapsible side panel listing `"Unassigned"` jobs sorted automatically by urgency (`Requested_Timeline`).
- **Real-Time Job Costing Panel:** Visible to `Dispatcher` and `Admin` when inspecting a job:
  - Displays `Total_Revenue` (from `Financials`), `Total_Labor_Cost`, editable lump-sum `Total_Materials_Cost`, `Mileage_Cost` (from Google Maps distance for moving jobs), and `Overhead_Cost`.
  - Computes live **Net Profit ($)** and **Margin (%)**:
    $$\text{Net Profit} = \text{Revenue} - (\text{Labor} + \text{Materials} + \text{Mileage} + \text{Overhead})$$

### C. Shift & Mobile Field App Workflow (PWA)
- **Daily Vehicle Log (`Daily_Logs`):** Before driving, the assigned driver completes a required pre-trip truck inspection checklist and enters `Start_Odometer`. While moving between jobs, the system calculates route mileage via Google Maps API. When finishing the shift, the driver must enter `End_Odometer` to close the daily log.
- **Pre-Job Brief & Safety Gate:** Displays client/location info, job notes, and a mandatory safety acknowledgment checkbox. GPS arrival is blocked until acknowledged.
- **GPS Arrival & Labor Clock:** Captures `GPS_Arrival_Stamp` (coordinates + timestamp), transitions job `Status` to `"In Progress"`, and starts labor tracking.
- **Collapsible Checklists & Photos:** Renders grouped collapsible task sections. Enforces per-item or job-level (`Requires_Detailed_Photos`) completion photo uploads.
- **Sign-Off & Time-Based Email Logic:** Captures digital signature on completion. If a job is marked `"Completed"` **after 6:00 PM PST** without a client signature, schedule a follow-up email for **8:00 AM PST the next morning** containing completion photos and a sign-off link. If completed **before 6:00 PM PST** without a signature, send immediately.

### D. Financials & QuickBooks Online Sync
- When a `Financials` record moves to `"Approved"`, trigger a Cloud Function to create the corresponding invoice in QuickBooks Online and save `QuickBooks_Invoice_ID` and `QuickBooks_Payment_Link`.
- Listen to QBO payment webhooks to update `Status` to `"Paid"` and `Balance_Due` to `0` in Firestore.
- Upon job completion, send the client their balance summary and payment link.

### E. Reputation Management Gate & Self-Service Client Portal
- **Two-Step SMS Review Gate:** 1 hour after a job becomes `"Completed"`, text the client asking for a rating from `1` to `5`:
  - Reply `4` or `5`: Automatically reply with the public Google Review link.
  - Reply `1`, `2`, or `3`: Automatically reply apologizing and inviting details, set `At_Risk_Flag: true` on the `Jobs` doc, and alert Dispatch immediately.
- **Customer Portal (Magic Link Auth):**
  - Passwordless sign-in via Firebase Magic Link.
  - Top summary banner highlights **Total Unpaid Balance** with a direct pay action.
  - Includes invoice history, upcoming/past job schedule with live status, and a **persistent "Request New Service"** button in the navigation header.

---

## 5. Build Execution Order for Claude Code
Execute the build in clean, verifiable increments:
1. **Project & Firebase Initialization:** Set up Next.js/TypeScript/Tailwind + PWA config, Firebase project wiring, Firestore collections/indexes, and role-based `firestore.rules` & `storage.rules`.
2. **Auth & Role Routing:** Implement login (email/password for staff + magic link for clients) and route guards for `Admin`, `Dispatcher`, `Field_Crew`, and `Client`.
3. **Dispatcher Board & Job Costing:** Build the vertical timeline, Thursday 11:00 PM PST availability lock logic, urgency-sorted unassigned drawer, lump-sum materials input, and live profit calculation.
4. **Mobile Crew PWA & Daily Logs:** Build pre-trip inspection + start/end odometer `Daily_Logs`, safety gate, GPS arrival, collapsible checklists, photo uploads, and the 6:00 PM PST / 8:00 AM PST sign-off logic.
5. **Client Portal:** Build the magic-link portal with top unpaid balance card, invoices/schedule views, and persistent "Request New Service" button/modal.
6. **Cloud Functions & Webhooks:** Implement Quo/Twilio SMS qualification + 1-hour 1–5 review gate, Google Maps mileage calculation, labor cost calculation, and QuickBooks Online invoice/payment sync.
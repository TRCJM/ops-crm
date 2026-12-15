/**
 * Seeds the local emulators with demo data.
 *   npm run emulators   (in another terminal)
 *   npm run seed
 * Logins (password "password123"): admin@demo.test, dispatch@demo.test, crew1@demo.test … crew3@demo.test
 * Client portal: alice@demo.test (magic link — the link is printed in the Auth emulator log / UI).
 */
process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= "127.0.0.1:9099";
process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= "127.0.0.1:9199";

import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, GeoPoint, Timestamp } from "firebase-admin/firestore";
import {
  DAYS,
  addDays,
  checklistFromTemplate,
  lockedThroughWeekStart,
  parseDateKey,
  toDateKey,
  wallTimeToDate,
  weekStartKey,
  type ChecklistTemplate,
} from "../packages/shared/src/index";

const projectId = process.env.GCLOUD_PROJECT ?? "demo-ops-crm";
initializeApp({ projectId });
const auth = getAuth();
const db = getFirestore();

async function user(email: string, name: string, role: string, wage: number) {
  let uid: string;
  try {
    uid = (await auth.getUserByEmail(email)).uid;
  } catch {
    uid = (await auth.createUser({ email, password: "password123", displayName: name, emailVerified: true })).uid;
  }
  await auth.setCustomUserClaims(uid, { role });
  await db.doc(`Users/${uid}`).set({ uid, Full_Name: name, Email: email, Phone_Number: "+15550000000", Role: role, Active: true });
  await db.doc(`Users/${uid}/Private/comp`).set({ Hourly_Wage: wage });
  return uid;
}

const at = (date: string, h: number, m = 0) => {
  const { year, month, day } = parseDateKey(date);
  return Timestamp.fromDate(wallTimeToDate(year, month, day, h, m));
};

async function resetEmulator() {
  const host = process.env.FIRESTORE_EMULATOR_HOST!;
  if (!/^(127\.0\.0\.1|localhost)/.test(host)) throw new Error("Refusing to reset a non-emulator Firestore");
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: "DELETE" });
}

async function main() {
  await resetEmulator();
  const today = toDateKey(new Date());
  const week = weekStartKey(new Date());

  await db.doc("System/settings").set({
    Business_Name: "Bright Move & Clean",
    Mileage_Rate: 0.67,
    Overhead_Mode: "per_hour",
    Overhead_Value: 15,
    Google_Review_URL: "https://g.page/r/demo/review",
    Portal_Base_URL: "http://localhost:3000",
    Dispatch_Alert_Phone: "",
    Dispatch_Alert_Email: "dispatch@demo.test",
  });
  await db.doc("System/locks").set({ lockedThroughWeekStart: lockedThroughWeekStart(new Date()) });

  await user("admin@demo.test", "Avery Admin", "Admin", 0);
  await user("dispatch@demo.test", "Dana Dispatch", "Dispatcher", 28);
  const crew = [
    await user("crew1@demo.test", "Carlos Rivera", "Field_Crew", 22),
    await user("crew2@demo.test", "Jamie Chen", "Field_Crew", 24),
    await user("crew3@demo.test", "Sam Patel", "Field_Crew", 20),
  ];
  const crewRef = (i: number) => db.doc(`Users/${crew[i]}`);

  // Availability: this week + next 2 weeks, Mon–Sat; Sam only afternoons.
  for (const w of [week, addDays(week, 7), addDays(week, 14)]) {
    const { year, month, day } = parseDateKey(w);
    for (const [i, uid] of crew.entries())
      for (const d of DAYS) {
        const avail = d !== "Sun";
        await db.doc(`Users/${uid}/Availability/${w}_${d}`).set({
          Week_Start_Date: Timestamp.fromDate(wallTimeToDate(year, month, day)),
          Week_Start: w,
          Day_Of_Week: d,
          Start_Time: i === 2 ? "12:00" : "07:00",
          End_Time: i === 2 ? "20:00" : "18:00",
          Is_Available: avail,
          Locked_At: w <= lockedThroughWeekStart(new Date()) ? Timestamp.now() : null,
        });
      }
  }

  const templates: ChecklistTemplate[] = [
    {
      Template_Name: "Standard Residential Move",
      Service_Type: "Moving",
      Sections: [
        { sectionTitle: "Arrival", items: [{ label: "Walkthrough with client", requiresPhoto: false }, { label: "Protect floors & door frames", requiresPhoto: true }] },
        { sectionTitle: "Loading", items: [{ label: "Wrap furniture in blankets", requiresPhoto: false }, { label: "Load & strap truck", requiresPhoto: true }] },
        { sectionTitle: "Delivery", items: [{ label: "Place items per client direction", requiresPhoto: false }, { label: "Reassemble furniture", requiresPhoto: false }, { label: "Final walkthrough", requiresPhoto: true }] },
      ],
    },
    {
      Template_Name: "Office Nightly Clean",
      Service_Type: "Commercial Cleaning",
      Sections: [
        { sectionTitle: "Restrooms", items: [{ label: "Sanitize fixtures", requiresPhoto: false }, { label: "Restock supplies", requiresPhoto: false }, { label: "Mop floors", requiresPhoto: true }] },
        { sectionTitle: "Kitchen / Break room", items: [{ label: "Wipe counters & appliances", requiresPhoto: false }, { label: "Empty trash & recycling", requiresPhoto: false }] },
        { sectionTitle: "Work areas", items: [{ label: "Vacuum carpets", requiresPhoto: false }, { label: "Dust desks & surfaces", requiresPhoto: false }, { label: "Lobby glass", requiresPhoto: true }] },
      ],
    },
  ];
  const tplRefs = [];
  for (const t of templates) tplRefs.push({ t, ref: await db.collection("Checklist_Templates").add(t) });

  const clients = [
    { Full_Name: "Alice Johnson", Phone_Number: "+15551110001", Email: "alice@demo.test", Company_Name: "", Lead_Source: "Referral" },
    { Full_Name: "Marcus Lee", Phone_Number: "+15551110002", Email: "marcus@demo.test", Company_Name: "Lee & Co. Law", Lead_Source: "Phone" },
    { Full_Name: "Priya Shah", Phone_Number: "+15551110003", Email: "priya@demo.test", Company_Name: "Northwind Offices", Lead_Source: "Quo SMS" },
  ];
  const cref = [];
  for (const c of clients) cref.push(await db.collection("Clients").add({ ...c, QuickBooks_Customer_ID: null, Created_At: Timestamp.now() }));

  const loc = (c: number, Label: string, Full_Address: string, lat: number, lng: number, Access_Notes = "") =>
    db.collection("Locations").add({ Client_ID: cref[c], Label, Full_Address, Coordinates: new GeoPoint(lat, lng), Access_Notes });
  const aliceFrom = await loc(0, "Origin", "1200 Pine St, Seattle, WA", 47.6145, -122.3265, "Street parking only; 3rd floor walk-up");
  const aliceTo = await loc(0, "Destination", "455 Main St, Bellevue, WA", 47.6101, -122.2015, "Freight elevator — book with front desk");
  const leeHq = await loc(1, "HQ", "800 5th Ave, Seattle, WA", 47.6062, -122.3321, "Badge at security desk; after 6pm use loading dock");
  const nwSite = await loc(2, "Site B", "2001 Westlake Ave, Seattle, WA", 47.6175, -122.3381, "Gate code 4821");

  const job = (o: Record<string, unknown>) => ({
    Destination_Location_ID: null,
    Assigned_Crew: [],
    Scheduled_Date: "",
    Arrival_Window_Start: null,
    Arrival_Window_End: null,
    Requires_Detailed_Photos: false,
    Job_Notes: "",
    Checklist: [],
    Completion_Photos: [],
    Client_Signature_URL: null,
    Signed_At: null,
    Follow_Up_Signature_Sent_At: null,
    GPS_Arrival_Stamp: null,
    Labor_Start_Time: null,
    Labor_End_Time: null,
    Review_Gate_Triggered_At: null,
    Review_Rating: null,
    At_Risk_Flag: false,
    Created_At: Timestamp.now(),
    ...o,
  });

  const moveJob = await db.collection("Jobs").add(
    job({
      Client_ID: cref[0], Location_ID: aliceFrom, Destination_Location_ID: aliceTo, Service_Type: "Moving",
      Assigned_Crew: [crewRef(0), crewRef(1)], Scheduled_Date: today, Arrival_Window_Start: at(today, 8), Arrival_Window_End: at(today, 9),
      Estimated_Duration_Hours: 5, Status: "Scheduled", Requested_Timeline: at(today, 8), Job_Notes: "2BR apartment, piano in living room.",
      Checklist: checklistFromTemplate(templates[0]), Client_Name: "Alice Johnson", Location_Address: "1200 Pine St, Seattle, WA",
    }),
  );
  await db.collection("Jobs").add(
    job({
      Client_ID: cref[1], Location_ID: leeHq, Service_Type: "Commercial Cleaning", Assigned_Crew: [crewRef(2)], Scheduled_Date: today,
      Arrival_Window_Start: at(today, 17), Arrival_Window_End: at(today, 18), Estimated_Duration_Hours: 3, Status: "Scheduled",
      Requested_Timeline: at(today, 17), Requires_Detailed_Photos: true, Checklist: checklistFromTemplate(templates[1]),
      Client_Name: "Marcus Lee", Location_Address: "800 5th Ave, Seattle, WA",
    }),
  );
  for (const [i, days, name, svc, locRef] of [
    [2, 0, "Priya Shah", "Commercial Cleaning", nwSite],
    [0, 3, "Alice Johnson", "Moving", aliceFrom],
    [1, -1, "Marcus Lee", "Commercial Cleaning", leeHq],
  ] as const)
    await db.collection("Jobs").add(
      job({
        Client_ID: cref[i], Location_ID: locRef, Service_Type: svc, Estimated_Duration_Hours: 2, Status: "Unassigned",
        Requested_Timeline: at(addDays(today, days), 9), Client_Name: name, Location_Address: "",
      }),
    );

  await db.collection("Financials").add({
    Client_ID: cref[0], Job_ID: moveJob, Status: "Unpaid",
    Line_Items: [{ description: "Moving crew (2 movers + truck)", quantity: 5, unitPrice: 160 }, { description: "Piano handling", quantity: 1, unitPrice: 150 }],
    Total_Amount: 950, Deposit_Paid: 200, Balance_Due: 750, Due_Date: at(addDays(today, 14), 12),
    QuickBooks_Invoice_ID: null, QuickBooks_Payment_Link: null,
  });
  await db.doc(`Job_Costing/${moveJob.id}`).set({ Total_Materials_Cost: 45 }, { merge: true });

  console.log(`Seeded ${projectId}: 5 staff, 3 clients, 5 jobs (today=${today}).`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

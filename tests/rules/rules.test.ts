import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, query, where, Timestamp } from "firebase/firestore";

let env: RulesTestEnvironment;

const as = (uid: string, claims: Record<string, unknown>) => env.authenticatedContext(uid, claims).firestore();
const admin = () => as("admin1", { role: "Admin" });
const dispatch = () => as("disp1", { role: "Dispatcher" });
const crew = (uid = "crew1") => as(uid, { role: "Field_Crew" });
const client = (clientId = "c1") => as("portal1", { role: "Client", clientId, email_verified: true });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-ops-crm-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
afterAll(() => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const u = (id: string) => doc(db, "Users", id);
    await setDoc(doc(db, "System", "locks"), { lockedThroughWeekStart: "2026-12-21" });
    await setDoc(u("crew1"), { uid: "crew1", Full_Name: "Crew One", Role: "Field_Crew", Active: true });
    await setDoc(u("crew2"), { uid: "crew2", Full_Name: "Crew Two", Role: "Field_Crew", Active: true });
    await setDoc(doc(db, "Users", "crew1", "Private", "comp"), { Hourly_Wage: 22 });
    await setDoc(doc(db, "Users", "crew2", "Private", "comp"), { Hourly_Wage: 25 });
    await setDoc(doc(db, "Clients", "c1"), { Full_Name: "Alice" });
    await setDoc(doc(db, "Clients", "c2"), { Full_Name: "Bob" });
    await setDoc(doc(db, "Jobs", "j1"), {
      Client_ID: doc(db, "Clients", "c1"),
      Assigned_Crew: [u("crew1")],
      Status: "Scheduled",
      Checklist: [],
      GPS_Arrival_Stamp: null,
      Safety_Acknowledged_At: null,
    });
    await setDoc(doc(db, "Jobs", "j2"), { Client_ID: doc(db, "Clients", "c2"), Assigned_Crew: [u("crew2")], Status: "Scheduled" });
    await setDoc(doc(db, "Job_Costing", "j1"), { Total_Labor_Cost: 100, Total_Materials_Cost: 0 });
    await setDoc(doc(db, "Financials", "f1"), { Client_ID: doc(db, "Clients", "c1"), Status: "Unpaid", Balance_Due: 50 });
    await setDoc(doc(db, "Financials", "f2"), { Client_ID: doc(db, "Clients", "c2"), Status: "Unpaid", Balance_Due: 70 });
  });
});

describe("wages and profit privacy", () => {
  it("crew cannot read another worker's wage, but can read their own", async () => {
    await assertFails(getDoc(doc(crew(), "Users", "crew2", "Private", "comp")));
    await assertSucceeds(getDoc(doc(crew(), "Users", "crew1", "Private", "comp")));
  });
  it("crew and clients cannot read job costing; dispatch can", async () => {
    await assertFails(getDoc(doc(crew(), "Job_Costing", "j1")));
    await assertFails(getDoc(doc(client(), "Job_Costing", "j1")));
    await assertSucceeds(getDoc(doc(dispatch(), "Job_Costing", "j1")));
  });
  it("dispatcher may edit only materials on costing; admin anything", async () => {
    await assertSucceeds(updateDoc(doc(dispatch(), "Job_Costing", "j1"), { Total_Materials_Cost: 42 }));
    await assertFails(updateDoc(doc(dispatch(), "Job_Costing", "j1"), { Total_Labor_Cost: 1 }));
    await assertSucceeds(updateDoc(doc(admin(), "Job_Costing", "j1"), { Total_Labor_Cost: 1 }));
  });
  it("crew cannot read financials", async () => {
    await assertFails(getDoc(doc(crew(), "Financials", "f1")));
  });
});

describe("jobs", () => {
  it("crew reads only assigned jobs", async () => {
    await assertSucceeds(getDoc(doc(crew(), "Jobs", "j1")));
    await assertFails(getDoc(doc(crew(), "Jobs", "j2")));
  });
  it("crew cannot reassign crew or change the client", async () => {
    const db = crew();
    await assertFails(updateDoc(doc(db, "Jobs", "j1"), { Assigned_Crew: [] }));
    await assertFails(updateDoc(doc(db, "Jobs", "j1"), { Status: "Unassigned" }));
  });
  it("GPS arrival is blocked until safety is acknowledged", async () => {
    const db = crew();
    const stamp = { coordinates: { latitude: 1, longitude: 2 }, timestamp: Timestamp.now() };
    await assertFails(updateDoc(doc(db, "Jobs", "j1"), { GPS_Arrival_Stamp: stamp, Status: "In Progress" }));
    await assertSucceeds(updateDoc(doc(db, "Jobs", "j1"), { Safety_Acknowledged_At: Timestamp.now() }));
    await assertSucceeds(updateDoc(doc(db, "Jobs", "j1"), { GPS_Arrival_Stamp: stamp, Status: "In Progress", Labor_Start_Time: Timestamp.now() }));
  });
});

describe("client portal scoping", () => {
  it("client reads only their own client doc, jobs and financials", async () => {
    const db = client("c1");
    await assertSucceeds(getDoc(doc(db, "Clients", "c1")));
    await assertFails(getDoc(doc(db, "Clients", "c2")));
    await assertSucceeds(getDoc(doc(db, "Jobs", "j1")));
    await assertFails(getDoc(doc(db, "Jobs", "j2")));
    await assertSucceeds(getDocs(query(collection(db, "Financials"), where("Client_ID", "==", doc(db, "Clients", "c1")))));
    await assertFails(getDocs(collection(db, "Financials")));
  });
  it("client can request service only for their own account, unassigned", async () => {
    const db = client("c1");
    await assertSucceeds(setDoc(doc(db, "Jobs", "new1"), { Client_ID: doc(db, "Clients", "c1"), Status: "Unassigned", Assigned_Crew: [] }));
    await assertFails(setDoc(doc(db, "Jobs", "new2"), { Client_ID: doc(db, "Clients", "c2"), Status: "Unassigned", Assigned_Crew: [] }));
    await assertFails(setDoc(doc(db, "Jobs", "new3"), { Client_ID: doc(db, "Clients", "c1"), Status: "Scheduled", Assigned_Crew: [] }));
  });
});

describe("availability lock", () => {
  const avail = (week: string) => ({ Week_Start: week, Day_Of_Week: "Mon", Start_Time: "08:00", End_Time: "17:00", Is_Available: true, Locked_At: null });
  it("crew cannot edit a locked week but can edit future weeks", async () => {
    const db = crew();
    await assertFails(setDoc(doc(db, "Users", "crew1", "Availability", "2026-12-21_Mon"), avail("2026-12-21")));
    await assertSucceeds(setDoc(doc(db, "Users", "crew1", "Availability", "2026-12-28_Mon"), avail("2026-12-28")));
  });
  it("crew cannot edit someone else's availability; dispatch can override locks", async () => {
    await assertFails(setDoc(doc(crew(), "Users", "crew2", "Availability", "2026-12-28_Mon"), avail("2026-12-28")));
    await assertSucceeds(setDoc(doc(dispatch(), "Users", "crew1", "Availability", "2026-12-21_Mon"), avail("2026-12-21")));
  });
});

describe("daily logs", () => {
  it("requires passed inspection and own driver id; end odometer must not go backwards", async () => {
    const db = crew();
    const base = { Driver_ID: doc(db, "Users", "crew1"), Date: "2026-12-15", Start_Odometer: 1000, End_Odometer: null, Shift_Ended_At: null };
    await assertFails(setDoc(doc(db, "Daily_Logs", "l0"), { ...base, Pre_Trip_Inspection_Passed: false }));
    await assertFails(setDoc(doc(db, "Daily_Logs", "l1"), { ...base, Driver_ID: doc(db, "Users", "crew2"), Pre_Trip_Inspection_Passed: true }));
    await assertSucceeds(setDoc(doc(db, "Daily_Logs", "l2"), { ...base, Pre_Trip_Inspection_Passed: true }));
    await assertFails(updateDoc(doc(db, "Daily_Logs", "l2"), { End_Odometer: 900, Shift_Ended_At: Timestamp.now() }));
    await assertSucceeds(updateDoc(doc(db, "Daily_Logs", "l2"), { End_Odometer: 1120, Shift_Ended_At: Timestamp.now() }));
    await assertFails(updateDoc(doc(db, "Daily_Logs", "l2"), { End_Odometer: 1200 }));
  });
});

describe("system", () => {
  it("integration secrets are never client-readable", async () => {
    await assertFails(getDoc(doc(admin(), "Integrations", "quickbooks")));
    await assertFails(getDoc(doc(admin(), "System", "qbo")));
    await assertSucceeds(getDoc(doc(crew(), "System", "settings")));
  });
});

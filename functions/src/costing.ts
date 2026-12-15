import { laborCost, laborHours, mileageCost, overheadCost, round2 } from "@ops/shared";
import { col, db, getSettings, type DocumentReference, Timestamp } from "./admin";
import { routeMiles, type Waypoint } from "./maps";

async function waypointFor(ref: DocumentReference | null): Promise<Waypoint | null> {
  if (!ref) return null;
  const loc = (await ref.get()).data();
  if (!loc) return null;
  const c = loc.Coordinates as { latitude: number; longitude: number } | null;
  return c ? { lat: c.latitude, lng: c.longitude, address: loc.Full_Address } : { address: loc.Full_Address };
}

/** Origin → destination driving miles for a moving job. */
export async function jobRouteMiles(job: FirebaseFirestore.DocumentData): Promise<number | null> {
  if (job.Service_Type !== "Moving" || !job.Destination_Location_ID) return null;
  const [a, b] = await Promise.all([waypointFor(job.Location_ID), waypointFor(job.Destination_Location_ID)]);
  if (!a || !b) return null;
  return routeMiles([a, b]);
}

export async function crewWages(crew: DocumentReference[]): Promise<number[]> {
  const snaps = await Promise.all(crew.map((u) => u.collection("Private").doc("comp").get()));
  return snaps.map((s) => Number(s.data()?.Hourly_Wage) || 0);
}

export async function jobRevenue(jobRef: DocumentReference): Promise<number> {
  const snap = await col("financials").where("Job_ID", "==", jobRef).get();
  return round2(snap.docs.reduce((s, d) => s + (Number(d.data().Total_Amount) || 0), 0));
}

/**
 * Recomputes Job_Costing for a job (everything except the dispatcher's lump-sum materials).
 * Labor uses actual on-site hours once the job is finished, otherwise the estimate.
 */
export async function recalcCosting(jobRef: DocumentReference, opts: { recomputeMiles?: boolean } = {}) {
  const job = (await jobRef.get()).data();
  if (!job) return;
  const settings = await getSettings();
  const costRef = col("jobCosting").doc(jobRef.id);
  const existing = (await costRef.get()).data() ?? {};

  const start = (job.Labor_Start_Time as Timestamp | null)?.toDate() ?? null;
  const end = (job.Labor_End_Time as Timestamp | null)?.toDate() ?? null;
  const actual = !!(start && end);
  const hours = actual ? laborHours(start, end) : Number(job.Estimated_Duration_Hours) || 0;
  const wages = await crewWages((job.Assigned_Crew ?? []) as DocumentReference[]);
  const revenue = await jobRevenue(jobRef);

  let miles = Number(existing.Calculated_Miles) || 0;
  if (opts.recomputeMiles) {
    const m = await jobRouteMiles(job);
    if (m !== null) miles = m;
    else if (job.Service_Type !== "Moving" || !job.Destination_Location_ID) miles = 0;
  }

  await costRef.set(
    {
      Total_Labor_Cost: laborCost(hours, wages),
      Labor_Hours: round2(hours),
      Labor_Is_Estimate: !actual,
      Total_Materials_Cost: Number(existing.Total_Materials_Cost) || 0,
      Calculated_Miles: miles,
      Mileage_Cost: mileageCost(miles, settings.Mileage_Rate),
      Overhead_Cost: overheadCost(settings, revenue, hours),
      Revenue: revenue,
      Updated_At: Timestamp.now(),
    },
    { merge: true },
  );
}

export { db };

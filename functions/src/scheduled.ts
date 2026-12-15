import { onSchedule } from "firebase-functions/v2/scheduler";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import { BUSINESS_TZ, lockedThroughWeekStart } from "@ops/shared";
import { col, db, FieldValue, Timestamp, type DocumentReference } from "./admin";
import { routeMiles, type Waypoint } from "./maps";
import { MAPS_API_KEY } from "./params";

/** Locks all crew availability for the upcoming week. Runs Thursdays 11:00 PM Pacific. */
export async function runAvailabilityLock(now = new Date()) {
  const through = lockedThroughWeekStart(now);
  await col("system").doc("locks").set({ lockedThroughWeekStart: through, Updated_At: FieldValue.serverTimestamp() }, { merge: true });
  const snap = await db.collectionGroup("Availability").where("Week_Start", "==", through).where("Locked_At", "==", null).get();
  const writer = db.bulkWriter();
  snap.docs.forEach((d) => writer.update(d.ref, { Locked_At: Timestamp.fromDate(now) }));
  await writer.close();
  logger.info(`Locked availability through week of ${through} (${snap.size} docs)`);
  return { through, locked: snap.size };
}

export const lockAvailability = onSchedule({ schedule: "0 23 * * 4", timeZone: BUSINESS_TZ }, async () => {
  await runAvailabilityLock();
});

/**
 * When a driver closes their daily log, compute the Google Maps route mileage
 * through that day's jobs (in arrival order) for comparison with the odometer.
 */
export const onDailyLogClosed = onDocumentUpdated({ document: "Daily_Logs/{id}", secrets: [MAPS_API_KEY] }, async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!after || before?.Shift_Ended_At || !after.Shift_Ended_At) return;
  const jobs = await col("jobs")
    .where("Assigned_Crew", "array-contains", after.Driver_ID as DocumentReference)
    .where("Scheduled_Date", "==", after.Date)
    .get();
  const ordered = jobs.docs
    .map((d) => d.data())
    .sort((a, b) => (a.Arrival_Window_Start?.toMillis() ?? 0) - (b.Arrival_Window_Start?.toMillis() ?? 0));
  const points: Waypoint[] = [];
  for (const j of ordered) {
    for (const ref of [j.Location_ID, j.Destination_Location_ID] as (DocumentReference | null)[]) {
      if (!ref) continue;
      const loc = (await ref.get()).data();
      if (!loc) continue;
      points.push(loc.Coordinates ? { lat: loc.Coordinates.latitude, lng: loc.Coordinates.longitude } : { address: loc.Full_Address });
    }
  }
  const miles = points.length >= 2 ? await routeMiles(points.slice(0, 27)) : 0;
  const odo = after.End_Odometer != null ? Number(after.End_Odometer) - Number(after.Start_Odometer) : null;
  await event.data!.after.ref.update({ Route_Miles: miles ?? null, Odometer_Miles: odo });
});

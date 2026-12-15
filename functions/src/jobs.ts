import { randomBytes } from "node:crypto";
import { onDocumentWritten, onDocumentCreated } from "firebase-functions/v2/firestore";
import { onTaskDispatched } from "firebase-functions/v2/tasks";
import { getFunctions } from "firebase-admin/functions";
import { GeoPoint } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {
  MESSAGES,
  REVIEW_GATE_DELAY_MS,
  formatDate,
  formatMoney,
  signatureFollowUpAt,
  toE164,
} from "@ops/shared";
import { alertDispatch, col, db, escapeHtml, FieldValue, getSettings, queueEmail, Timestamp, type DocumentReference } from "./admin";
import { recalcCosting } from "./costing";
import { geocode } from "./maps";
import { MAPS_API_KEY, SMS_SECRETS } from "./params";
import { smsProvider } from "./sms/provider";
import { sendOnThread, upsertThread } from "./sms/threads";

const refEq = (a?: DocumentReference | null, b?: DocumentReference | null) => (a?.path ?? null) === (b?.path ?? null);
const crewKey = (c?: DocumentReference[]) => (c ?? []).map((r) => r.path).sort().join(",");

export const onJobWritten = onDocumentWritten(
  { document: "Jobs/{jobId}", secrets: [MAPS_API_KEY, ...SMS_SECRETS] },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) {
      await col("jobCosting").doc(event.params.jobId).delete().catch(() => undefined);
      return;
    }
    const jobRef = event.data!.after.ref as DocumentReference;

    const routeChanged =
      !before ||
      !refEq(before.Location_ID, after.Location_ID) ||
      !refEq(before.Destination_Location_ID, after.Destination_Location_ID) ||
      before.Service_Type !== after.Service_Type;
    const costInputsChanged =
      routeChanged ||
      crewKey(before?.Assigned_Crew) !== crewKey(after.Assigned_Crew) ||
      before?.Estimated_Duration_Hours !== after.Estimated_Duration_Hours ||
      !before?.Labor_End_Time !== !after.Labor_End_Time;

    if (costInputsChanged) await recalcCosting(jobRef, { recomputeMiles: routeChanged });

    if (before?.Status !== "Completed" && after.Status === "Completed") await handleCompletion(jobRef, after);

    if (!before && after.Requested_Via === "Portal") {
      await alertDispatch("SERVICE_REQUEST", `New ${after.Service_Type} request from the client portal (${after.Client_Name ?? ""})`, { jobRef });
    }
  },
);

async function clientOf(job: FirebaseFirestore.DocumentData) {
  const snap = job.Client_ID ? await (job.Client_ID as DocumentReference).get() : null;
  return snap?.data() ?? null;
}

async function handleCompletion(jobRef: DocumentReference, job: FirebaseFirestore.DocumentData) {
  const completedAt = (job.Completed_At as Timestamp | undefined)?.toDate() ?? (job.Labor_End_Time as Timestamp | undefined)?.toDate() ?? new Date();
  if (!job.Completed_At) await jobRef.update({ Completed_At: Timestamp.fromDate(completedAt) });

  // 1) Signature follow-up: before 6 PM Pacific → now; after → 8 AM next morning.
  if (!job.Client_Signature_URL) {
    const { sendAt, immediate } = signatureFollowUpAt(completedAt);
    if (immediate) await sendSignOffEmail(jobRef.id);
    else await getFunctions().taskQueue("signOffEmailTask").enqueue({ jobId: jobRef.id }, { scheduleTime: sendAt });
  }

  // 2) Review gate SMS one hour after completion.
  await getFunctions()
    .taskQueue("reviewRequestTask")
    .enqueue({ jobId: jobRef.id }, { scheduleTime: new Date(completedAt.getTime() + REVIEW_GATE_DELAY_MS) });

  // 3) Balance summary + payment link.
  await sendBalanceSummary(jobRef, job);
}

async function createSignOffToken(jobId: string): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await col("signOffTokens").doc(token).set({
    Job_ID: col("jobs").doc(jobId),
    Created_At: FieldValue.serverTimestamp(),
    Expires_At: Timestamp.fromMillis(Date.now() + 30 * 24 * 3600 * 1000),
    Used_At: null,
  });
  return token;
}

/** Emails the client completion photos and a sign-off link (unless already signed). */
export async function sendSignOffEmail(jobId: string) {
  const jobRef = col("jobs").doc(jobId);
  const job = (await jobRef.get()).data();
  if (!job || job.Client_Signature_URL || job.Follow_Up_Signature_Sent_At) return;
  const client = await clientOf(job);
  if (!client?.Email) {
    logger.warn("No client email for sign-off follow-up", { jobId });
    return;
  }
  const settings = await getSettings();
  const token = await createSignOffToken(jobId);
  const link = `${settings.Portal_Base_URL}/sign-off?t=${token}`;
  const photos = ((job.Completion_Photos ?? []) as string[])
    .slice(0, 12)
    .map((u) => `<img src="${escapeHtml(u)}" width="180" style="margin:4px;border-radius:6px" />`)
    .join("");
  await queueEmail(
    client.Email,
    `Please sign off on your ${job.Service_Type} service — ${settings.Business_Name}`,
    `<p>Hi ${escapeHtml(client.Full_Name || "there")},</p>
     <p>Your ${escapeHtml(job.Service_Type)} job on ${escapeHtml(job.Scheduled_Date || "")} is complete. Here are the completion photos:</p>
     <div>${photos || "<em>No photos attached.</em>"}</div>
     <p><a href="${link}" style="background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Review &amp; sign off</a></p>
     <p>— ${escapeHtml(settings.Business_Name)}</p>`,
    { jobId },
  );
  await jobRef.update({ Follow_Up_Signature_Sent_At: FieldValue.serverTimestamp() });
}

export const signOffEmailTask = onTaskDispatched<{ jobId: string }>(
  { retryConfig: { maxAttempts: 5, minBackoffSeconds: 60 }, rateLimits: { maxConcurrentDispatches: 6 } },
  async (req) => {
    await sendSignOffEmail(req.data.jobId);
  },
);

/** Two-step review gate, step 1: ask for a 1–5 rating. */
export async function sendReviewRequest(jobId: string) {
  const jobRef = col("jobs").doc(jobId);
  const job = (await jobRef.get()).data();
  if (!job || job.Review_Gate_Triggered_At || job.Status !== "Completed") return;
  const client = await clientOf(job);
  if (!client?.Phone_Number) return;
  const settings = await getSettings();
  const phone = toE164(client.Phone_Number);
  const threadRef = await upsertThread(phone, "REVIEW_RATING_PENDING", { clientRef: job.Client_ID, jobRef });
  await sendOnThread(threadRef, phone, MESSAGES.askRating(settings.Business_Name), true);
  await jobRef.update({ Review_Gate_Triggered_At: FieldValue.serverTimestamp() });
}

export const reviewRequestTask = onTaskDispatched<{ jobId: string }>(
  { secrets: SMS_SECRETS, retryConfig: { maxAttempts: 3, minBackoffSeconds: 60 } },
  async (req) => {
    await sendReviewRequest(req.data.jobId);
  },
);

async function sendBalanceSummary(jobRef: DocumentReference, job: FirebaseFirestore.DocumentData) {
  const fin = await col("financials").where("Job_ID", "==", jobRef).limit(1).get();
  if (fin.empty) return;
  const f = fin.docs[0].data();
  const client = await clientOf(job);
  if (!client) return;
  const settings = await getSettings();
  const balance = Number(f.Balance_Due) || 0;
  const pay = f.QuickBooks_Payment_Link ? `Pay online: ${f.QuickBooks_Payment_Link}` : `View your balance: ${settings.Portal_Base_URL}/portal`;
  const text =
    balance > 0
      ? `${settings.Business_Name}: your job is complete! Balance due: ${formatMoney(balance)}. ${pay}`
      : `${settings.Business_Name}: your job is complete and your balance is paid in full. Thank you!`;
  if (client.Email)
    await queueEmail(
      client.Email,
      `Job complete — balance ${formatMoney(balance)}`,
      `<p>Hi ${escapeHtml(client.Full_Name || "there")},</p>
       <p>Your job on ${escapeHtml(job.Scheduled_Date ? formatDate(new Date(job.Scheduled_Date + "T12:00:00Z")) : "")} is complete.</p>
       <p>Total: ${formatMoney(Number(f.Total_Amount) || 0)}<br/>Deposit paid: ${formatMoney(Number(f.Deposit_Paid) || 0)}<br/><strong>Balance due: ${formatMoney(balance)}</strong></p>
       ${f.QuickBooks_Payment_Link && balance > 0 ? `<p><a href="${escapeHtml(f.QuickBooks_Payment_Link)}">Pay now</a></p>` : ""}`,
    );
  if (client.Phone_Number) await smsProvider().send(toE164(client.Phone_Number), text).catch((e) => logger.error("balance SMS failed", e));
}

/** Geocode new locations so the board/maps have coordinates. */
export const onLocationCreated = onDocumentCreated({ document: "Locations/{id}", secrets: [MAPS_API_KEY] }, async (event) => {
  const loc = event.data?.data();
  if (!loc || loc.Coordinates) return;
  const g = await geocode(loc.Full_Address);
  if (g) await event.data!.ref.update({ Coordinates: new GeoPoint(g.lat, g.lng) });
});

/** Keep costing revenue/overhead fresh when financials change. */
export const onFinancialCostingSync = onDocumentWritten("Financials/{id}", async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  const jobRef = (after?.Job_ID ?? before?.Job_ID) as DocumentReference | undefined;
  if (!jobRef) return;
  if (before?.Total_Amount === after?.Total_Amount && refEq(before?.Job_ID, after?.Job_ID)) return;
  await recalcCosting(jobRef);
});

export { db };

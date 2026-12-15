import { onCall, HttpsError } from "firebase-functions/v2/https";
import { col, FieldValue, storage, Timestamp, type DocumentReference } from "./admin";
import { SMS_SECRETS } from "./params";
import { sendOnThread, upsertThread } from "./sms/threads";

async function loadToken(token: string) {
  if (!token || token.length < 20) throw new HttpsError("invalid-argument", "Invalid link");
  const t = await col("signOffTokens").doc(token).get();
  const d = t.data();
  if (!d) throw new HttpsError("not-found", "This sign-off link is invalid.");
  if ((d.Expires_At as Timestamp).toMillis() < Date.now()) throw new HttpsError("deadline-exceeded", "This sign-off link has expired.");
  return { ref: t.ref, jobRef: d.Job_ID as DocumentReference, used: !!d.Used_At };
}

/** Public (token-gated): job summary for the sign-off page. */
export const getSignOff = onCall<{ token: string }>(async (req) => {
  const { jobRef } = await loadToken(req.data.token);
  const job = (await jobRef.get()).data();
  if (!job) throw new HttpsError("not-found", "Job not found");
  return {
    serviceType: job.Service_Type,
    scheduledDate: job.Scheduled_Date,
    clientName: job.Client_Name ?? "",
    address: job.Location_Address ?? "",
    photos: job.Completion_Photos ?? [],
    checklist: (job.Checklist ?? []).map((i: any) => ({ section: i.section, text: i.text, completed: i.completed })),
    signed: !!job.Client_Signature_URL,
  };
});

/** Public (token-gated): stores the client's signature PNG and stamps Signed_At. */
export const submitSignOff = onCall<{ token: string; signaturePng: string; signerName: string }>(async (req) => {
  const { ref, jobRef } = await loadToken(req.data.token);
  const job = (await jobRef.get()).data();
  if (!job) throw new HttpsError("not-found", "Job not found");
  if (job.Client_Signature_URL) return { ok: true, alreadySigned: true };
  const m = /^data:image\/png;base64,(.+)$/.exec(req.data.signaturePng ?? "");
  if (!m) throw new HttpsError("invalid-argument", "Signature image required");
  const buf = Buffer.from(m[1], "base64");
  if (buf.length > 2 * 1024 * 1024) throw new HttpsError("invalid-argument", "Signature too large");

  const bucket = storage.bucket();
  const path = `jobs/${jobRef.id}/signature/client-${Date.now()}.png`;
  const token = crypto.randomUUID();
  await bucket.file(path).save(buf, { contentType: "image/png", metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}` : "https://firebasestorage.googleapis.com";
  const url = `${host}/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;

  await jobRef.update({ Client_Signature_URL: url, Signed_At: FieldValue.serverTimestamp(), Signer_Name: String(req.data.signerName ?? "").slice(0, 100) });
  await ref.update({ Used_At: FieldValue.serverTimestamp() });
  return { ok: true };
});

/** Dispatcher sends a manual SMS from the inbox (live takeover). */
export const sendSms = onCall<{ threadId: string; body: string }>({ secrets: SMS_SECRETS }, async (req) => {
  if (!req.auth || !["Admin", "Dispatcher"].includes(String(req.auth.token.role))) throw new HttpsError("permission-denied", "Not allowed");
  const body = String(req.data.body ?? "").trim();
  if (!body) throw new HttpsError("invalid-argument", "Message required");
  const thread = await col("smsThreads").doc(req.data.threadId).get();
  if (!thread.exists) throw new HttpsError("not-found", "Thread not found");
  await thread.ref.update({ Live_Takeover: true, Unread_By_Dispatch: false });
  await sendOnThread(thread.ref, thread.data()!.Phone_Number, body, false, req.auth.uid);
  return { ok: true };
});

/** Dispatcher starts a new SMS conversation with a phone number. */
export const startSmsThread = onCall<{ phone: string; body: string }>({ secrets: SMS_SECRETS }, async (req) => {
  if (!req.auth || !["Admin", "Dispatcher"].includes(String(req.auth.token.role))) throw new HttpsError("permission-denied", "Not allowed");
  const ref = await upsertThread(req.data.phone, "DISPATCH_HANDOFF");
  await ref.update({ Live_Takeover: true });
  await sendOnThread(ref, req.data.phone, req.data.body, false, req.auth.uid);
  return { threadId: ref.id };
});

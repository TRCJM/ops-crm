import { onRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { advance, toE164, type QualificationStage, type SmsAction } from "@ops/shared";
import { alertDispatch, col, FieldValue, getSettings, Timestamp, type DocumentReference } from "../admin";
import { SMS_SECRETS } from "../params";
import { SignatureError, smsProvider } from "./provider";
import { findClientByPhone, findThread, logMessage, sendOnThread } from "./threads";

const STALE_MS = 30 * 24 * 3600 * 1000;

/**
 * Inbound SMS webhook (Twilio or Quo). Point the provider's webhook at:
 *   https://<region>-<project>.cloudfunctions.net/smsInbound
 */
export const smsInbound = onRequest({ secrets: SMS_SECRETS }, async (req, res) => {
  const provider = smsProvider();
  let msg;
  try {
    msg = provider.parseInbound({ rawBody: req.rawBody, body: req.body, headers: req.headers, path: req.path === "/" ? "/smsInbound" : req.path });
  } catch (e) {
    if (e instanceof SignatureError) {
      logger.warn(e.message);
      res.status(403).send("Forbidden");
      return;
    }
    throw e;
  }
  if (msg) await handleInbound(msg.from, msg.body);
  const ack = provider.ack();
  res.set("Content-Type", ack.contentType).status(200).send(ack.body);
});

export async function handleInbound(fromRaw: string, body: string, now = new Date()) {
  const phone = toE164(fromRaw);
  const settings = await getSettings();
  const client = await findClientByPhone(phone);
  let threadDoc = await findThread(phone);
  let threadRef: DocumentReference;

  if (!threadDoc) {
    threadRef = await col("smsThreads").add({
      Client_ID: client?.ref ?? null,
      Job_ID: null,
      Phone_Number: phone,
      Qualification_Stage: null,
      Collected_Info: {},
      Last_Message_At: FieldValue.serverTimestamp(),
      Unread_By_Dispatch: true,
      Live_Takeover: false,
    });
  } else {
    threadRef = threadDoc.ref;
  }
  const thread = threadDoc?.data() ?? {};
  const lastAt = (thread.Last_Message_At as Timestamp | undefined)?.toMillis() ?? 0;
  await logMessage(threadRef, "inbound", body, false);

  // Dispatcher took over: no automation except the review gate.
  const stage = (thread.Qualification_Stage ?? null) as QualificationStage | null;
  const reviewStage = stage === "REVIEW_RATING_PENDING" || stage === "REVIEW_FEEDBACK_PENDING";
  if (thread.Live_Takeover && !reviewStage) {
    await threadRef.update({ Unread_By_Dispatch: true });
    return;
  }

  const result = advance({
    stage,
    collected: thread.Collected_Info ?? {},
    body,
    now,
    businessName: settings.Business_Name,
    reviewUrl: settings.Google_Review_URL,
    stale: lastAt > 0 && now.getTime() - lastAt > STALE_MS,
  });

  await threadRef.update({
    Qualification_Stage: result.stage,
    Collected_Info: result.collected,
    Unread_By_Dispatch: result.unreadByDispatch || !!thread.Unread_By_Dispatch,
    Client_ID: thread.Client_ID ?? client?.ref ?? null,
  });

  for (const action of result.actions) await runAction(action, { phone, threadRef, clientRef: (thread.Client_ID ?? client?.ref ?? null) as DocumentReference | null, jobRef: (thread.Job_ID ?? null) as DocumentReference | null });

  if (result.reply) await sendOnThread(threadRef, phone, result.reply, true);
}

async function runAction(
  action: SmsAction,
  ctx: { phone: string; threadRef: DocumentReference; clientRef: DocumentReference | null; jobRef: DocumentReference | null },
) {
  switch (action.type) {
    case "CREATE_LEAD": {
      let clientRef = ctx.clientRef;
      if (!clientRef) {
        clientRef = await col("clients").add({
          Full_Name: "",
          Phone_Number: ctx.phone,
          Email: "",
          Company_Name: "",
          Lead_Source: "Quo SMS",
          QuickBooks_Customer_ID: null,
          Created_At: FieldValue.serverTimestamp(),
        });
      }
      const jobRef = await col("jobs").add({
        Client_ID: clientRef,
        Location_ID: null,
        Destination_Location_ID: null,
        Service_Type: action.serviceType,
        Assigned_Crew: [],
        Scheduled_Date: "",
        Arrival_Window_Start: null,
        Arrival_Window_End: null,
        Estimated_Duration_Hours: 2,
        Status: "Unassigned",
        Requested_Timeline: Timestamp.fromDate(action.requestedTimeline),
        Requires_Detailed_Photos: false,
        Job_Notes: `SMS lead. Requested timeline: "${action.timeline}"`,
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
        Client_Name: ctx.phone,
        Requested_Via: "SMS",
        Created_At: FieldValue.serverTimestamp(),
      });
      await ctx.threadRef.update({ Client_ID: clientRef, Job_ID: jobRef });
      ctx.clientRef = clientRef;
      ctx.jobRef = jobRef;
      break;
    }
    case "RECORD_RATING":
      if (ctx.jobRef) await ctx.jobRef.update({ Review_Rating: action.rating });
      break;
    case "FLAG_AT_RISK":
      if (ctx.jobRef) await ctx.jobRef.update({ At_Risk_Flag: true });
      break;
    case "RECORD_FEEDBACK":
      if (ctx.jobRef) await ctx.jobRef.update({ Review_Feedback: action.text });
      break;
    case "ALERT_DISPATCH":
      await alertDispatch(action.reason.startsWith("At-risk") ? "AT_RISK" : "LEAD_HANDOFF", `${action.reason} (${ctx.phone})`, {
        jobRef: ctx.jobRef,
        threadId: ctx.threadRef.id,
        notify: async (s) => {
          if (s.Dispatch_Alert_Phone && action.reason.startsWith("At-risk"))
            await smsProvider().send(s.Dispatch_Alert_Phone, `ALERT: ${action.reason} — ${ctx.phone}`);
        },
      });
      break;
  }
}

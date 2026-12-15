import type { QualificationStage } from "@ops/shared";
import { col, FieldValue, type DocumentReference } from "../admin";
import { smsProvider } from "./provider";

/** Most recent thread for a phone number, or null. */
export async function findThread(phone: string) {
  const snap = await col("smsThreads").where("Phone_Number", "==", phone).orderBy("Last_Message_At", "desc").limit(1).get();
  return snap.empty ? null : snap.docs[0];
}

export async function findClientByPhone(phone: string) {
  const snap = await col("clients").where("Phone_Number", "==", phone).limit(1).get();
  return snap.empty ? null : snap.docs[0];
}

export async function logMessage(
  threadRef: DocumentReference,
  direction: "inbound" | "outbound",
  body: string,
  automated: boolean,
  senderUid: string | null = null,
) {
  await threadRef.collection("Messages").add({
    Direction: direction,
    Body: body,
    Sent_At: FieldValue.serverTimestamp(),
    Automated: automated,
    Sender_UID: senderUid,
  });
  await threadRef.update({ Last_Message_At: FieldValue.serverTimestamp(), Last_Message_Preview: body.slice(0, 120) });
}

/** Sends an SMS and records it on the thread. */
export async function sendOnThread(threadRef: DocumentReference, to: string, body: string, automated: boolean, senderUid: string | null = null) {
  await smsProvider().send(to, body);
  await logMessage(threadRef, "outbound", body, automated, senderUid);
}

/** Gets (or creates) the thread for a phone number and moves it to `stage`. */
export async function upsertThread(
  phone: string,
  stage: QualificationStage,
  fields: { clientRef?: DocumentReference | null; jobRef?: DocumentReference | null } = {},
) {
  const existing = await findThread(phone);
  const data: Record<string, unknown> = { Qualification_Stage: stage, Last_Message_At: FieldValue.serverTimestamp() };
  if (fields.clientRef !== undefined) data.Client_ID = fields.clientRef;
  if (fields.jobRef !== undefined) data.Job_ID = fields.jobRef;
  if (existing) {
    await existing.ref.update(data);
    return existing.ref;
  }
  return col("smsThreads").add({
    Client_ID: null,
    Job_ID: null,
    Phone_Number: phone,
    Collected_Info: {},
    Unread_By_Dispatch: false,
    Live_Takeover: false,
    ...data,
  });
}

import { initializeApp, getApps } from "firebase-admin/app";
import { FieldValue, getFirestore, Timestamp, type DocumentReference } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { COLLECTIONS, DEFAULT_SETTINGS, type Settings } from "@ops/shared";

if (!getApps().length) initializeApp();

export const db = getFirestore();
export const auth = getAuth();
export const storage = getStorage();
export { FieldValue, Timestamp };
export type { DocumentReference };

export const col = (name: keyof typeof COLLECTIONS) => db.collection(COLLECTIONS[name]);

export async function getSettings(): Promise<Settings> {
  const snap = await col("system").doc("settings").get();
  return { ...DEFAULT_SETTINGS, ...(snap.data() as Partial<Settings> | undefined) };
}

/** Queues an email for the Firebase "Trigger Email" extension (mail collection). */
export async function queueEmail(to: string, subject: string, html: string, extra: Record<string, unknown> = {}) {
  if (!to) return;
  await col("mail").add({ to, message: { subject, html }, createdAt: FieldValue.serverTimestamp(), ...extra });
}

export async function alertDispatch(
  type: "AT_RISK" | "LEAD_HANDOFF" | "SERVICE_REQUEST" | "QBO_ERROR",
  message: string,
  opts: { jobRef?: DocumentReference | null; threadId?: string | null; notify?: (s: Settings) => Promise<void> } = {},
) {
  await col("alerts").add({
    Type: type,
    Message: message,
    Job_ID: opts.jobRef ?? null,
    Thread_ID: opts.threadId ?? null,
    Created_At: FieldValue.serverTimestamp(),
    Read: false,
  });
  const settings = await getSettings();
  if (settings.Dispatch_Alert_Email) await queueEmail(settings.Dispatch_Alert_Email, `[Dispatch] ${type.replace("_", " ")}`, `<p>${escapeHtml(message)}</p>`);
  if (opts.notify) await opts.notify(settings);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

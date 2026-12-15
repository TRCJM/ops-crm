import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { lockedThroughWeekStart, STAFF_ROLES, type Role } from "@ops/shared";
import { auth, col, FieldValue } from "./admin";

/** Mirrors Users/{uid}.Role into custom claims; inactive users lose access. */
export const syncClaims = onDocumentWritten("Users/{uid}", async (event) => {
  const uid = event.params.uid;
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (before && after && before.Role === after.Role && before.Active === after.Active) return;
  try {
    if (!after || !after.Active) {
      await auth.setCustomUserClaims(uid, null);
      if (after) await auth.updateUser(uid, { disabled: true });
    } else {
      await auth.setCustomUserClaims(uid, { role: after.Role });
      await auth.updateUser(uid, { disabled: false });
    }
    await auth.revokeRefreshTokens(uid);
  } catch (e: any) {
    if (e?.code !== "auth/user-not-found") throw e;
  }
});

function requireRole(req: { auth?: { token: Record<string, unknown> } }, roles: string[]) {
  if (!req.auth || !roles.includes(String(req.auth.token.role))) throw new HttpsError("permission-denied", "Not allowed");
}

/** Admin creates a staff login + profile + private wage. */
export const createStaffUser = onCall<{ email: string; password: string; fullName: string; phone: string; role: Role; hourlyWage: number }>(
  async (req) => {
    requireRole(req, ["Admin"]);
    const d = req.data;
    if (!STAFF_ROLES.includes(d.role)) throw new HttpsError("invalid-argument", "Bad role");
    if (!d.email || !d.password || d.password.length < 8) throw new HttpsError("invalid-argument", "Email and an 8+ char password required");
    const user = await auth.createUser({ email: d.email, password: d.password, displayName: d.fullName });
    await auth.setCustomUserClaims(user.uid, { role: d.role });
    const ref = col("users").doc(user.uid);
    await ref.set({ uid: user.uid, Full_Name: d.fullName, Email: d.email, Phone_Number: d.phone ?? "", Role: d.role, Active: true });
    await ref.collection("Private").doc("comp").set({ Hourly_Wage: Number(d.hourlyWage) || 0 });
    return { uid: user.uid };
  },
);

/** First-run only: makes the caller Admin when no Admin exists yet. */
export const bootstrapAdmin = onCall<{ fullName?: string }>(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const admins = await col("users").where("Role", "==", "Admin").limit(1).get();
  if (!admins.empty) throw new HttpsError("failed-precondition", "An admin already exists");
  const uid = req.auth.uid;
  const u = await auth.getUser(uid);
  await col("users").doc(uid).set({ uid, Full_Name: req.data.fullName || u.displayName || u.email, Email: u.email, Phone_Number: "", Role: "Admin", Active: true });
  await col("users").doc(uid).collection("Private").doc("comp").set({ Hourly_Wage: 0 });
  await auth.setCustomUserClaims(uid, { role: "Admin" });
  await col("system").doc("locks").set({ lockedThroughWeekStart: lockedThroughWeekStart(new Date()) }, { merge: true });
  return { ok: true };
});

/**
 * Called by the client portal right after magic-link sign-in. Links the verified
 * email to its Clients record and sets {role: "Client", clientId} claims.
 */
export const claimPortalAccess = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const { email, email_verified, role } = req.auth.token as Record<string, unknown>;
  if (role && role !== "Client") return { role };
  if (!email || !email_verified) throw new HttpsError("permission-denied", "Verified email required");
  const snap = await col("clients").where("Email", "==", String(email).toLowerCase()).limit(1).get();
  const snap2 = snap.empty ? await col("clients").where("Email", "==", String(email)).limit(1).get() : snap;
  if (snap2.empty) throw new HttpsError("not-found", "No client account is linked to this email. Please contact us.");
  const clientId = snap2.docs[0].id;
  await auth.setCustomUserClaims(req.auth.uid, { role: "Client", clientId });
  await snap2.docs[0].ref.update({ Portal_UID: req.auth.uid, Portal_Linked_At: FieldValue.serverTimestamp() });
  return { role: "Client", clientId };
});

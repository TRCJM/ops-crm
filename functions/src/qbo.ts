import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { onRequest, onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import { lineItemsTotal, round2 } from "@ops/shared";
import { alertDispatch, col, FieldValue, Timestamp, type DocumentReference } from "./admin";
import {
  QBO_CLIENT_ID,
  QBO_CLIENT_SECRET,
  QBO_ENV,
  QBO_ITEM_ID,
  QBO_REDIRECT_URI,
  QBO_SECRETS,
  QBO_WEBHOOK_VERIFIER,
  secretValue,
} from "./params";

const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
const MINOR = "minorversion=75";
const apiBase = () =>
  QBO_ENV.value() === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com";
const tokenDoc = () => col("system").firestore.collection("Integrations").doc("quickbooks");

interface QboTokens {
  realmId: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
}

function basicAuth() {
  return "Basic " + Buffer.from(`${secretValue(QBO_CLIENT_ID)}:${secretValue(QBO_CLIENT_SECRET)}`).toString("base64");
}

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error(`QBO token error ${res.status}: ${await res.text()}`);
  return (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
}

async function getTokens(): Promise<QboTokens | null> {
  const t = (await tokenDoc().get()).data() as QboTokens | undefined;
  if (!t) return null;
  if (Date.now() < t.accessExpiresAt - 60_000) return t;
  const r = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refreshToken });
  const next = { ...t, accessToken: r.access_token, refreshToken: r.refresh_token, accessExpiresAt: Date.now() + r.expires_in * 1000 };
  await tokenDoc().set(next, { merge: true });
  return next;
}

async function qbo<T = any>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const t = await getTokens();
  if (!t) throw new Error("QuickBooks is not connected");
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(`${apiBase()}/v3/company/${t.realmId}/${path}${sep}${MINOR}`, {
    method,
    headers: { Authorization: `Bearer ${t.accessToken}`, Accept: "application/json", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`QBO ${method} ${path} → ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

/** Admin-only: returns the Intuit consent URL. */
export const qboConnect = onCall({ secrets: QBO_SECRETS }, async (req) => {
  if (req.auth?.token.role !== "Admin") throw new HttpsError("permission-denied", "Admins only");
  const state = randomBytes(16).toString("hex");
  await tokenDoc().set({ pendingState: state }, { merge: true });
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: secretValue(QBO_CLIENT_ID),
    response_type: "code",
    scope: "com.intuit.quickbooks.accounting com.intuit.quickbooks.payment",
    redirect_uri: QBO_REDIRECT_URI.value(),
    state,
  }).toString();
  return { url: url.toString() };
});

/** OAuth redirect target (set QBO_REDIRECT_URI to this function's URL). */
export const qboCallback = onRequest({ secrets: QBO_SECRETS }, async (req, res) => {
  const { code, realmId, state } = req.query as Record<string, string>;
  const saved = (await tokenDoc().get()).data();
  if (!code || !realmId || !state || state !== saved?.pendingState) {
    res.status(400).send("Invalid QuickBooks callback");
    return;
  }
  const r = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: QBO_REDIRECT_URI.value() });
  await tokenDoc().set({
    realmId,
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    accessExpiresAt: Date.now() + r.expires_in * 1000,
    connectedAt: Timestamp.now(),
    pendingState: FieldValue.delete(),
  });
  res.send("QuickBooks connected. You can close this window.");
});

const esc = (s: string) => s.replace(/'/g, "\\'");

async function ensureCustomer(clientRef: DocumentReference): Promise<string> {
  const client = (await clientRef.get()).data()!;
  if (client.QuickBooks_Customer_ID) return client.QuickBooks_Customer_ID;
  const display = (client.Company_Name || client.Full_Name || client.Phone_Number || clientRef.id).slice(0, 100);
  const found = await qbo("GET", `query?query=${encodeURIComponent(`select Id from Customer where DisplayName = '${esc(display)}'`)}`);
  let id: string | undefined = found.QueryResponse?.Customer?.[0]?.Id;
  if (!id) {
    const created = await qbo("POST", "customer", {
      DisplayName: display,
      GivenName: client.Full_Name?.split(" ")[0] || undefined,
      FamilyName: client.Full_Name?.split(" ").slice(1).join(" ") || undefined,
      CompanyName: client.Company_Name || undefined,
      PrimaryEmailAddr: client.Email ? { Address: client.Email } : undefined,
      PrimaryPhone: client.Phone_Number ? { FreeFormNumber: client.Phone_Number } : undefined,
    });
    id = created.Customer.Id as string;
  }
  await clientRef.update({ QuickBooks_Customer_ID: id });
  return id!;
}

/** Financials → "Approved": create the QBO invoice and store its id + payment link. */
export const onFinancialApproved = onDocumentWritten({ document: "Financials/{id}", secrets: QBO_SECRETS }, async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!after || after.Status !== "Approved" || before?.Status === "Approved" || after.QuickBooks_Invoice_ID) return;
  const ref = event.data!.after.ref;
  try {
    const customerId = await ensureCustomer(after.Client_ID);
    const client = (await (after.Client_ID as DocumentReference).get()).data()!;
    const lines = (after.Line_Items ?? []) as { description: string; quantity: number; unitPrice: number }[];
    const invoice = await qbo("POST", "invoice", {
      CustomerRef: { value: customerId },
      Line: lines.map((l) => ({
        DetailType: "SalesItemLineDetail",
        Amount: round2(l.quantity * l.unitPrice),
        Description: l.description,
        SalesItemLineDetail: { ItemRef: { value: QBO_ITEM_ID.value() }, Qty: l.quantity, UnitPrice: l.unitPrice },
      })),
      Deposit: Number(after.Deposit_Paid) || 0,
      DueDate: after.Due_Date ? (after.Due_Date as Timestamp).toDate().toISOString().slice(0, 10) : undefined,
      BillEmail: client.Email ? { Address: client.Email } : undefined,
      AllowOnlineCreditCardPayment: true,
      AllowOnlineACHPayment: true,
      PrivateNote: `Job ${(after.Job_ID as DocumentReference).id}`,
    });
    const id = invoice.Invoice.Id as string;
    const withLink = await qbo("GET", `invoice/${id}?include=invoiceLink`);
    const total = lineItemsTotal(lines);
    await ref.update({
      QuickBooks_Invoice_ID: id,
      QuickBooks_Payment_Link: withLink.Invoice?.InvoiceLink ?? null,
      Total_Amount: total,
      Balance_Due: Number(withLink.Invoice?.Balance ?? round2(total - (Number(after.Deposit_Paid) || 0))),
      Status: "Unpaid",
      QuickBooks_Sync_Error: null,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.error("QBO invoice creation failed", msg);
    await ref.update({ QuickBooks_Sync_Error: msg.slice(0, 500) });
    await alertDispatch("QBO_ERROR", `QuickBooks invoice failed for financial ${ref.id}: ${msg.slice(0, 200)}`);
  }
});

function verifyIntuit(raw: Buffer, signature: string | undefined): boolean {
  const verifier = secretValue(QBO_WEBHOOK_VERIFIER);
  if (!verifier) return false;
  const expected = createHmac("sha256", verifier).update(raw).digest("base64");
  const a = Buffer.from(expected), b = Buffer.from(signature ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Extracts changed Payment / Invoice entity ids from both legacy and CloudEvents webhook payloads. */
export function paymentEntities(body: any): { name: string; id: string }[] {
  const out: { name: string; id: string }[] = [];
  for (const n of body?.eventNotifications ?? [])
    for (const e of n.dataChangeEvent?.entities ?? []) out.push({ name: e.name, id: String(e.id) });
  for (const ce of Array.isArray(body) ? body : []) {
    const m = String(ce.type ?? "").match(/qbo\.(\w+)\./i);
    if (m && ce.intuitentityid) out.push({ name: m[1][0].toUpperCase() + m[1].slice(1), id: String(ce.intuitentityid) });
  }
  return out.filter((e) => e.name === "Payment" || e.name === "Invoice");
}

/** Syncs one QBO invoice's balance into Firestore. */
async function syncInvoice(invoiceId: string) {
  const inv = (await qbo("GET", `invoice/${invoiceId}`)).Invoice;
  const snap = await col("financials").where("QuickBooks_Invoice_ID", "==", invoiceId).limit(1).get();
  if (snap.empty) return;
  const balance = Number(inv.Balance) || 0;
  await snap.docs[0].ref.update({ Balance_Due: balance, Status: balance <= 0 ? "Paid" : "Unpaid" });
}

/** QBO webhook endpoint: payments mark the linked invoice Paid / Balance 0. */
export const qboWebhook = onRequest({ secrets: [...QBO_SECRETS, QBO_WEBHOOK_VERIFIER] }, async (req, res) => {
  if (!verifyIntuit(req.rawBody, req.get("intuit-signature"))) {
    res.status(401).send("Bad signature");
    return;
  }
  res.status(200).send("ok"); // Intuit expects a fast ack.
  try {
    for (const e of paymentEntities(req.body)) {
      if (e.name === "Invoice") await syncInvoice(e.id);
      else {
        const payment = (await qbo("GET", `payment/${e.id}`)).Payment;
        for (const line of payment?.Line ?? [])
          for (const t of line.LinkedTxn ?? []) if (t.TxnType === "Invoice") await syncInvoice(String(t.TxnId));
      }
    }
  } catch (err) {
    logger.error("QBO webhook processing failed", err);
  }
});

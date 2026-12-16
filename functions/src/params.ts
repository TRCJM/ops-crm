import { defineSecret, defineString } from "firebase-functions/params";

// Non-secret config (set in functions/.env or at deploy prompt).
export const SMS_PROVIDER = defineString("SMS_PROVIDER", { default: "twilio", description: "twilio | quo" });
export const SMS_FROM_NUMBER = defineString("SMS_FROM_NUMBER", { default: "", description: "E.164 sending number" });
export const QUO_API_BASE = defineString("QUO_API_BASE", { default: "https://api.openphone.com/v1" });
export const QBO_ENV = defineString("QBO_ENV", { default: "sandbox", description: "sandbox | production" });
export const QBO_ITEM_ID = defineString("QBO_ITEM_ID", { default: "1", description: "QBO service item used for invoice lines" });
export const QBO_REDIRECT_URI = defineString("QBO_REDIRECT_URI", { default: "" });
export const PUBLIC_WEBHOOK_BASE = defineString("PUBLIC_WEBHOOK_BASE", {
  default: "",
  description: "Public base URL of the functions (used to verify Twilio signatures), e.g. https://us-central1-ops-crm-prod-d673f.cloudfunctions.net",
});

// Secrets (firebase functions:secrets:set NAME). In the emulator, put values in functions/.secret.local.
export const TWILIO_ACCOUNT_SID = defineSecret("TWILIO_ACCOUNT_SID");
export const TWILIO_AUTH_TOKEN = defineSecret("TWILIO_AUTH_TOKEN");
export const QUO_API_KEY = defineSecret("QUO_API_KEY");
export const QUO_WEBHOOK_SECRET = defineSecret("QUO_WEBHOOK_SECRET");
export const QBO_CLIENT_ID = defineSecret("QBO_CLIENT_ID");
export const QBO_CLIENT_SECRET = defineSecret("QBO_CLIENT_SECRET");
export const QBO_WEBHOOK_VERIFIER = defineSecret("QBO_WEBHOOK_VERIFIER");
export const MAPS_API_KEY = defineSecret("MAPS_API_KEY");

export const SMS_SECRETS = [TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, QUO_API_KEY, QUO_WEBHOOK_SECRET];
export const QBO_SECRETS = [QBO_CLIENT_ID, QBO_CLIENT_SECRET];

/** Placeholder stored by scripts/cloudshell-deploy.sh for secrets that aren't configured yet. */
export const UNSET_SECRET = "UNSET";

/** Reads a secret without throwing when it isn't configured (integration then no-ops). */
export function secretValue(s: { value(): string }): string {
  try {
    const v = (s.value() || "").trim();
    return v === UNSET_SECRET ? "" : v;
  } catch {
    return "";
  }
}

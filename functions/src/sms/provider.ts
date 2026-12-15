import { createHmac, timingSafeEqual } from "node:crypto";
import * as logger from "firebase-functions/logger";
import {
  PUBLIC_WEBHOOK_BASE,
  QUO_API_BASE,
  QUO_API_KEY,
  QUO_WEBHOOK_SECRET,
  SMS_FROM_NUMBER,
  SMS_PROVIDER,
  TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN,
  secretValue,
} from "../params";

export interface InboundSms {
  from: string;
  to: string;
  body: string;
}

export interface WebhookRequest {
  rawBody: Buffer;
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
  path: string;
}

export interface SmsProvider {
  name: "twilio" | "quo";
  send(to: string, body: string): Promise<void>;
  /** Verifies the webhook and extracts the message; null = ignore (not an inbound SMS). Throws on bad signature. */
  parseInbound(req: WebhookRequest): InboundSms | null;
  /** HTTP response body for the webhook. */
  ack(): { contentType: string; body: string };
}

const header = (req: WebhookRequest, name: string) => {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export class SignatureError extends Error {}

/** Twilio Programmable Messaging. */
export const twilio: SmsProvider = {
  name: "twilio",
  async send(to, body) {
    const sid = secretValue(TWILIO_ACCOUNT_SID);
    const token = secretValue(TWILIO_AUTH_TOKEN);
    if (!sid || !token || !SMS_FROM_NUMBER.value()) {
      logger.warn("Twilio not configured; SMS not sent", { to, body });
      return;
    }
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: to, From: SMS_FROM_NUMBER.value(), Body: body }),
    });
    if (!res.ok) throw new Error(`Twilio send failed ${res.status}: ${await res.text()}`);
  },
  parseInbound(req) {
    const params = (req.body ?? {}) as Record<string, string>;
    const token = secretValue(TWILIO_AUTH_TOKEN);
    if (token) {
      // https://www.twilio.com/docs/usage/security#validating-requests
      const url = `${PUBLIC_WEBHOOK_BASE.value()}${req.path}`;
      const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
      const expected = createHmac("sha1", token).update(data).digest("base64");
      if (!safeEqual(expected, header(req, "x-twilio-signature") ?? "")) throw new SignatureError("Bad Twilio signature");
    }
    if (!params.From || params.Body === undefined) return null;
    return { from: params.From, to: params.To ?? "", body: params.Body };
  },
  ack: () => ({ contentType: "text/xml", body: "<Response></Response>" }),
};

/** Quo (formerly OpenPhone). */
export const quo: SmsProvider = {
  name: "quo",
  async send(to, body) {
    const key = secretValue(QUO_API_KEY);
    if (!key || !SMS_FROM_NUMBER.value()) {
      logger.warn("Quo not configured; SMS not sent", { to, body });
      return;
    }
    const res = await fetch(`${QUO_API_BASE.value()}/messages`, {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({ content: body, from: SMS_FROM_NUMBER.value(), to: [to] }),
    });
    if (!res.ok) throw new Error(`Quo send failed ${res.status}: ${await res.text()}`);
  },
  parseInbound(req) {
    const secret = secretValue(QUO_WEBHOOK_SECRET);
    if (secret) {
      // Header format: hmac;1;<timestamp>;<base64 digest> over `${timestamp}.${rawBody}`.
      const [, , ts, sig] = (header(req, "openphone-signature") ?? header(req, "quo-signature") ?? "").split(";");
      const expected = createHmac("sha256", Buffer.from(secret, "base64"))
        .update(`${ts}.${req.rawBody.toString("utf8")}`)
        .digest("base64");
      if (!ts || !sig || !safeEqual(expected, sig)) throw new SignatureError("Bad Quo signature");
    }
    const evt = req.body as { type?: string; data?: { object?: { from?: string; to?: string | string[]; text?: string; body?: string; direction?: string } } };
    if (evt?.type !== "message.received") return null;
    const o = evt.data?.object ?? {};
    if (o.direction && o.direction !== "incoming") return null;
    return { from: o.from ?? "", to: Array.isArray(o.to) ? o.to[0] : o.to ?? "", body: o.text ?? o.body ?? "" };
  },
  ack: () => ({ contentType: "application/json", body: "{}" }),
};

export function smsProvider(): SmsProvider {
  return SMS_PROVIDER.value() === "quo" ? quo : twilio;
}

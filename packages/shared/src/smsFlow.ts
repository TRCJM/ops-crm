import type { CollectedInfo, QualificationStage, ServiceType } from "./types";
import { addDays, parseDateKey, toDateKey, toWallTime, wallTimeToDate } from "./time";

export type SmsAction =
  | { type: "CREATE_LEAD"; serviceType: ServiceType; timeline: string; requestedTimeline: Date }
  | { type: "RECORD_RATING"; rating: number }
  | { type: "FLAG_AT_RISK" }
  | { type: "ALERT_DISPATCH"; reason: string }
  | { type: "RECORD_FEEDBACK"; text: string };

export interface FlowInput {
  stage: QualificationStage | null; // null = new thread
  collected: CollectedInfo;
  body: string;
  now: Date;
  businessName: string;
  reviewUrl: string;
  /** Last message on a COMPLETED/handoff thread was long ago → restart qualification. */
  stale?: boolean;
}

export interface FlowResult {
  stage: QualificationStage;
  collected: CollectedInfo;
  reply: string | null;
  actions: SmsAction[];
  unreadByDispatch: boolean;
}

const YES = /^\s*(y|yes|yeah|yep|yup|sure|ok|okay|please|si|sí)\b/i;
const NO = /^\s*(n|no|nope|nah|not)\b/i;

export const MESSAGES = {
  greeting: (biz: string) =>
    `Hi! Thanks for texting ${biz}. Are you looking for a quote? Reply YES or NO.`,
  askService: "Great! What service do you need? Reply 1 for Moving or 2 for Commercial Cleaning.",
  askTimeline: "Got it. When do you need the service? (e.g. ASAP, tomorrow, next week, or a date like 3/15)",
  handoff: "Thanks! A dispatcher has your details and will text you shortly with your quote.",
  noQuote: "No problem — a team member will reply to you here shortly.",
  reaskQuote: "Sorry, I didn't catch that. Are you looking for a quote? Reply YES or NO.",
  reaskService: "Please reply 1 for Moving or 2 for Commercial Cleaning.",
  askRating: (biz: string) =>
    `Thanks for choosing ${biz}! How did we do today? Reply with a number from 1 (poor) to 5 (excellent).`,
  reaskRating: "Please reply with a number from 1 to 5.",
  positive: (url: string) =>
    url
      ? `Thank you so much! It would mean a lot if you shared your experience here: ${url}`
      : "Thank you so much! We appreciate your business.",
  negative:
    "We're really sorry your experience wasn't perfect. Could you tell us what went wrong? A manager will personally follow up.",
  feedbackThanks: "Thank you for the details. A manager will contact you shortly to make this right.",
};

export function parseServiceType(body: string): ServiceType | null {
  const t = body.trim().toLowerCase();
  if (/^1\b/.test(t) || /\bmov(e|ing)\b/.test(t)) return "Moving";
  if (/^2\b/.test(t) || /clean/.test(t)) return "Commercial Cleaning";
  return null;
}

/** Extracts a 1–5 rating from a reply like "5", "4 stars", "I'd say 3". */
export function parseRating(body: string): number | null {
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  const m = body.match(/\b([1-5])\b/);
  if (m) return Number(m[1]);
  const w = body.toLowerCase().match(/\b(one|two|three|four|five)\b/);
  return w ? words[w[1]] : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Best-effort timeline → requested date (Pacific). Unknown text defaults to 14 days out. */
export function parseTimeline(text: string, now: Date): Date {
  const t = text.trim().toLowerCase();
  const today = toDateKey(now);
  const at = (key: string) => {
    const { year, month, day } = parseDateKey(key);
    return wallTimeToDate(year, month, day, 9, 0);
  };
  if (/asap|urgent|right away|now|today|emergency/.test(t)) return now;
  if (/tomorrow|tmrw/.test(t)) return at(addDays(today, 1));
  if (/weekend/.test(t)) {
    const wd = toWallTime(now).weekday;
    return at(addDays(today, (6 - wd + 7) % 7 || 7));
  }
  if (/next week/.test(t)) return at(addDays(today, 7));
  if (/this week/.test(t)) return at(addDays(today, 3));
  if (/next month/.test(t)) return at(addDays(today, 30));
  const inDays = t.match(/in (\d+) days?/);
  if (inDays) return at(addDays(today, Number(inDays[1])));
  const inWeeks = t.match(/in (\d+) weeks?/);
  if (inWeeks) return at(addDays(today, Number(inWeeks[1]) * 7));

  const year = toWallTime(now).year;
  const pick = (m: number, d: number, y?: number) => {
    let yy = y ? (y < 100 ? 2000 + y : y) : year;
    let key = `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (!y && key < today) key = `${yy + 1}${key.slice(4)}`;
    return at(key);
  };
  const slash = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slash) {
    const m = Number(slash[1]), d = Number(slash[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return pick(m, d, slash[3] ? Number(slash[3]) : undefined);
  }
  const named = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})/);
  if (named) return pick(MONTHS.indexOf(named[1]) + 1, Number(named[2]));
  return at(addDays(today, 14));
}

/** Pure state machine for the automated SMS receptionist and review gate. */
export function advance(input: FlowInput): FlowResult {
  const { body, collected, now } = input;
  let stage = input.stage;
  if (stage === null || (input.stale && (stage === "COMPLETED" || stage === "DISPATCH_HANDOFF"))) {
    return {
      stage: "AWAITING_QUOTE_NEED",
      collected: {},
      reply: MESSAGES.greeting(input.businessName),
      actions: [],
      unreadByDispatch: true,
    };
  }

  switch (stage) {
    case "AWAITING_QUOTE_NEED":
      if (YES.test(body))
        return { stage: "AWAITING_SERVICE_TYPE", collected: { ...collected, wantsQuote: true }, reply: MESSAGES.askService, actions: [], unreadByDispatch: false };
      if (NO.test(body))
        return {
          stage: "DISPATCH_HANDOFF",
          collected: { ...collected, wantsQuote: false },
          reply: MESSAGES.noQuote,
          actions: [{ type: "ALERT_DISPATCH", reason: "Inbound SMS — not a quote request, needs a reply" }],
          unreadByDispatch: true,
        };
      // A first message that already names a service counts as a quote request.
      {
        const svc = parseServiceType(body);
        if (svc && !/^\s*[12]\s*$/.test(body))
          return { stage: "AWAITING_TIMELINE", collected: { ...collected, wantsQuote: true, serviceType: svc }, reply: MESSAGES.askTimeline, actions: [], unreadByDispatch: false };
      }
      return { stage, collected, reply: MESSAGES.reaskQuote, actions: [], unreadByDispatch: false };

    case "AWAITING_SERVICE_TYPE": {
      const svc = parseServiceType(body);
      if (!svc) return { stage, collected, reply: MESSAGES.reaskService, actions: [], unreadByDispatch: false };
      return { stage: "AWAITING_TIMELINE", collected: { ...collected, serviceType: svc }, reply: MESSAGES.askTimeline, actions: [], unreadByDispatch: false };
    }

    case "AWAITING_TIMELINE": {
      const timeline = body.trim().slice(0, 200);
      const serviceType = (collected.serviceType as ServiceType) || "Moving";
      return {
        stage: "DISPATCH_HANDOFF",
        collected: { ...collected, timeline },
        reply: MESSAGES.handoff,
        actions: [
          { type: "CREATE_LEAD", serviceType, timeline, requestedTimeline: parseTimeline(timeline, now) },
          { type: "ALERT_DISPATCH", reason: `New ${serviceType} quote lead (${timeline}) — ready for live takeover` },
        ],
        unreadByDispatch: true,
      };
    }

    case "REVIEW_RATING_PENDING": {
      const rating = parseRating(body);
      if (rating === null) return { stage, collected, reply: MESSAGES.reaskRating, actions: [], unreadByDispatch: false };
      if (rating >= 4)
        return { stage: "COMPLETED", collected, reply: MESSAGES.positive(input.reviewUrl), actions: [{ type: "RECORD_RATING", rating }], unreadByDispatch: false };
      return {
        stage: "REVIEW_FEEDBACK_PENDING",
        collected,
        reply: MESSAGES.negative,
        actions: [
          { type: "RECORD_RATING", rating },
          { type: "FLAG_AT_RISK" },
          { type: "ALERT_DISPATCH", reason: `At-risk client: rated ${rating}/5` },
        ],
        unreadByDispatch: true,
      };
    }

    case "REVIEW_FEEDBACK_PENDING":
      return {
        stage: "DISPATCH_HANDOFF",
        collected,
        reply: MESSAGES.feedbackThanks,
        actions: [
          { type: "RECORD_FEEDBACK", text: body.trim() },
          { type: "ALERT_DISPATCH", reason: `At-risk client feedback: "${body.trim().slice(0, 140)}"` },
        ],
        unreadByDispatch: true,
      };

    case "DISPATCH_HANDOFF":
    case "COMPLETED":
    default:
      // A human owns the conversation now; just surface it in the inbox.
      return { stage: stage as QualificationStage, collected, reply: null, actions: [], unreadByDispatch: true };
  }
}

/** Normalizes a US phone number to E.164 (+1XXXXXXXXXX). */
export function toE164(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return `+${digits}`;
}

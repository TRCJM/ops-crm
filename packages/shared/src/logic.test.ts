import { describe, expect, it } from "vitest";
import { laborCost, laborHours, lineItemsTotal, overheadCost, profit } from "./costing";
import { advance, parseRating, parseServiceType, parseTimeline, toE164 } from "./smsFlow";
import { completionBlockers } from "./checklist";
import { toDateKey, wallTimeToDate } from "./time";

const base = { collected: {}, now: wallTimeToDate(2026, 12, 15, 10, 0), businessName: "Acme", reviewUrl: "https://g.page/r/x" };

describe("costing", () => {
  it("computes net profit and margin", () => {
    const p = profit(1000, { Total_Labor_Cost: 400, Total_Materials_Cost: 50, Mileage_Cost: 25.5, Overhead_Cost: 60 });
    expect(p).toEqual({ revenue: 1000, totalCost: 535.5, netProfit: 464.5, marginPct: 46.45 });
  });
  it("margin is null with no revenue", () => {
    expect(profit(0, { Total_Labor_Cost: 10, Total_Materials_Cost: 0, Mileage_Cost: 0, Overhead_Cost: 0 }).marginPct).toBeNull();
  });
  it("labor = hours × sum of wages", () => {
    const h = laborHours(new Date("2026-01-01T10:00:00Z"), new Date("2026-01-01T13:30:00Z"));
    expect(h).toBe(3.5);
    expect(laborCost(h, [20, 25])).toBe(157.5);
  });
  it("overhead modes", () => {
    expect(overheadCost({ Overhead_Mode: "per_hour", Overhead_Value: 15 }, 1000, 2)).toBe(30);
    expect(overheadCost({ Overhead_Mode: "percent_revenue", Overhead_Value: 10 }, 1000, 2)).toBe(100);
    expect(overheadCost({ Overhead_Mode: "flat_per_job", Overhead_Value: 40 }, 1000, 2)).toBe(40);
  });
  it("line items", () => {
    expect(lineItemsTotal([{ description: "a", quantity: 3, unitPrice: 19.99 }])).toBe(59.97);
  });
});

describe("SMS qualification flow", () => {
  it("runs quote → service → timeline → handoff", () => {
    let r = advance({ ...base, stage: null, body: "hi" });
    expect(r.stage).toBe("AWAITING_QUOTE_NEED");
    r = advance({ ...base, stage: r.stage, collected: r.collected, body: "yes please" });
    expect(r.stage).toBe("AWAITING_SERVICE_TYPE");
    r = advance({ ...base, stage: r.stage, collected: r.collected, body: "2" });
    expect(r.stage).toBe("AWAITING_TIMELINE");
    expect(r.collected.serviceType).toBe("Commercial Cleaning");
    r = advance({ ...base, stage: r.stage, collected: r.collected, body: "tomorrow" });
    expect(r.stage).toBe("DISPATCH_HANDOFF");
    const lead = r.actions.find((a) => a.type === "CREATE_LEAD");
    expect(lead && lead.type === "CREATE_LEAD" && toDateKey(lead.requestedTimeline)).toBe("2026-12-16");
    expect(r.unreadByDispatch).toBe(true);
  });
  it("re-asks on unclear answers", () => {
    expect(advance({ ...base, stage: "AWAITING_SERVICE_TYPE", body: "huh" }).stage).toBe("AWAITING_SERVICE_TYPE");
    expect(advance({ ...base, stage: "AWAITING_QUOTE_NEED", body: "what?" }).stage).toBe("AWAITING_QUOTE_NEED");
  });
  it("does not automate once a human owns the thread", () => {
    expect(advance({ ...base, stage: "DISPATCH_HANDOFF", body: "hello?" }).reply).toBeNull();
  });
  it("restarts stale completed threads", () => {
    expect(advance({ ...base, stage: "COMPLETED", body: "hi", stale: true }).stage).toBe("AWAITING_QUOTE_NEED");
  });
});

describe("review gate", () => {
  it("4–5 sends the review link", () => {
    const r = advance({ ...base, stage: "REVIEW_RATING_PENDING", body: "5!" });
    expect(r.reply).toContain("https://g.page/r/x");
    expect(r.actions).toEqual([{ type: "RECORD_RATING", rating: 5 }]);
  });
  it("1–3 apologizes, flags at-risk and alerts dispatch", () => {
    const r = advance({ ...base, stage: "REVIEW_RATING_PENDING", body: "2" });
    expect(r.stage).toBe("REVIEW_FEEDBACK_PENDING");
    expect(r.actions.map((a) => a.type)).toEqual(["RECORD_RATING", "FLAG_AT_RISK", "ALERT_DISPATCH"]);
  });
  it("parses ratings and services", () => {
    expect(parseRating("I'd give it a four")).toBe(4);
    expect(parseRating("10/10")).toBeNull();
    expect(parseServiceType("we need office cleaning")).toBe("Commercial Cleaning");
    expect(parseServiceType("moving!")).toBe("Moving");
  });
});

describe("helpers", () => {
  it("normalizes phone numbers", () => {
    expect(toE164("(555) 123-4567")).toBe("+15551234567");
    expect(toE164("+1 555 123 4567")).toBe("+15551234567");
  });
  it("parses timelines", () => {
    expect(toDateKey(parseTimeline("1/5", base.now))).toBe("2027-01-05");
    expect(toDateKey(parseTimeline("Dec 20", base.now))).toBe("2026-12-20");
    expect(toDateKey(parseTimeline("whenever", base.now))).toBe("2026-12-29");
  });
  it("blocks completion until requirements are met", () => {
    const job = {
      Checklist: [{ id: "a", section: "S", text: "t", completed: true, requires_photo: true, photo_url: null }],
      Completion_Photos: [],
      Requires_Detailed_Photos: false,
      GPS_Arrival_Stamp: {},
    };
    expect(completionBlockers(job)).toHaveLength(2);
    expect(completionBlockers({ ...job, Checklist: [{ ...job.Checklist[0], photo_url: "x" }], Completion_Photos: ["p"] })).toEqual([]);
  });
});

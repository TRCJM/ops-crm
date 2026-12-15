import { describe, expect, it } from "vitest";
import {
  isWeekLocked,
  lockInstantForWeek,
  lockedThroughWeekStart,
  signatureFollowUpAt,
  toDateKey,
  wallTimeToDate,
  weekStartKey,
} from "./time";

describe("wallTimeToDate", () => {
  it("handles PST (winter, UTC-8)", () => {
    expect(wallTimeToDate(2026, 12, 15, 18, 0).toISOString()).toBe("2026-12-16T02:00:00.000Z");
  });
  it("handles PDT (summer, UTC-7)", () => {
    expect(wallTimeToDate(2026, 7, 1, 8, 0).toISOString()).toBe("2026-07-01T15:00:00.000Z");
  });
});

describe("signatureFollowUpAt", () => {
  it("sends immediately before 6 PM Pacific", () => {
    const at = wallTimeToDate(2026, 12, 15, 17, 59);
    expect(signatureFollowUpAt(at)).toEqual({ sendAt: at, immediate: true });
  });
  it("defers to 8 AM next morning at/after 6 PM Pacific", () => {
    const r = signatureFollowUpAt(wallTimeToDate(2026, 12, 15, 18, 0));
    expect(r.immediate).toBe(false);
    expect(r.sendAt.toISOString()).toBe(wallTimeToDate(2026, 12, 16, 8, 0).toISOString());
  });
  it("crosses month/year boundaries", () => {
    const r = signatureFollowUpAt(wallTimeToDate(2026, 12, 31, 22, 30));
    expect(toDateKey(r.sendAt)).toBe("2027-01-01");
    expect(r.sendAt.toISOString()).toBe("2027-01-01T16:00:00.000Z");
  });
  it("is DST-aware on the spring-forward night", () => {
    // 2027-03-14 is DST start; 8 AM that morning is PDT (UTC-7).
    const r = signatureFollowUpAt(wallTimeToDate(2027, 3, 13, 19, 0));
    expect(r.sendAt.toISOString()).toBe("2027-03-14T15:00:00.000Z");
  });
});

describe("availability lock", () => {
  it("computes Monday week start in Pacific time", () => {
    expect(weekStartKey(wallTimeToDate(2026, 12, 15, 10, 0))).toBe("2026-12-14"); // Tuesday
    expect(weekStartKey(wallTimeToDate(2026, 12, 20, 23, 59))).toBe("2026-12-14"); // Sunday
  });
  it("locks next week at Thursday 11 PM Pacific", () => {
    expect(lockInstantForWeek("2026-12-21").toISOString()).toBe(wallTimeToDate(2026, 12, 17, 23, 0).toISOString());
    const before = wallTimeToDate(2026, 12, 17, 22, 59);
    const after = wallTimeToDate(2026, 12, 17, 23, 0);
    expect(lockedThroughWeekStart(before)).toBe("2026-12-14");
    expect(lockedThroughWeekStart(after)).toBe("2026-12-21");
    expect(isWeekLocked("2026-12-21", before)).toBe(false);
    expect(isWeekLocked("2026-12-21", after)).toBe(true);
    expect(isWeekLocked("2026-12-28", after)).toBe(false); // future weeks stay editable
  });
});

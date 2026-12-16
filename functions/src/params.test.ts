import { describe, expect, it } from "vitest";
import { secretValue } from "./params";

describe("secretValue", () => {
  it("returns the configured value", () => expect(secretValue({ value: () => "abc" })).toBe("abc"));
  it("treats the UNSET placeholder as not configured", () => expect(secretValue({ value: () => "UNSET" })).toBe(""));
  it("returns empty when reading throws", () =>
    expect(secretValue({ value: () => { throw new Error("missing"); } })).toBe(""));
});

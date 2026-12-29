import { describe, expect, it } from "vitest";
import { decimal, decimalAdd, decimalDiv, decimalMul, decimalSub } from "../src/lib/decimal";

describe("decimal arithmetic", () => {
  it("adds and subtracts high precision values without binary floating point drift", () => {
    expect(decimalAdd("0.1", "0.2")).toBe("0.3");
    expect(decimalSub("1.000000000000000001", "0.000000000000000002")).toBe("0.999999999999999999");
  });

  it("multiplies large token quantities and small unit prices exactly", () => {
    expect(decimalMul("123456789.123456789123456789", "0.00000001"))
      .toBe("1.23456789123456789123456789");
  });

  it("divides with an explicit 24-place precision and rounds half up", () => {
    expect(decimalDiv("1", "3")).toBe("0.333333333333333333333333");
    expect(decimalDiv("1", "6")).toBe("0.166666666666666666666667");
  });

  it("normalizes scientific notation from provider numeric fields", () => {
    expect(decimal(1e-8)).toBe("0.00000001");
  });
});

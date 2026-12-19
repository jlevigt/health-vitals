import { describe, expect, it } from "bun:test";
import { formatNumericValue, formatReferenceRange } from "./formatters";

describe("formatNumericValue", () => {
  it("formats integers without decimals and rounds floats to at most 2 decimals", () => {
    expect(formatNumericValue(100)).toBe("100");
    expect(formatNumericValue(5.4)).toBe("5.4");
    expect(formatNumericValue(5.456)).toBe("5.46");
    expect(formatNumericValue(5.0)).toBe("5");
  });
});

describe("formatReferenceRange", () => {
  it("formats bounded, lower-bounded, and upper-bounded intervals", () => {
    expect(formatReferenceRange(70, 99, { prefix: "Ref: ", unit: "mg/dL" })).toBe(
      "Ref: 70 – 99 mg/dL",
    );
    expect(formatReferenceRange(60, null, { unit: "mL/min" })).toBe("≥ 60 mL/min");
    expect(formatReferenceRange(null, 5.678, { prefix: "Ref: " })).toBe("Ref: ≤ 5.68");
  });

  it("returns configured emptyFallback when both bounds are null", () => {
    expect(formatReferenceRange(null, null)).toBeNull();
    expect(formatReferenceRange(null, null, { emptyFallback: "—" })).toBe("—");
  });

  it("respects formatNumbers: false for raw display intervals", () => {
    expect(formatReferenceRange(1.234, 5.678, { formatNumbers: false })).toBe("1.234 – 5.678");
  });
});

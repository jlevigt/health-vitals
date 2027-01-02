import { describe, expect, it } from "bun:test";
import {
  formatDeltaValue,
  formatFullDate,
  formatNetChangeValue,
  formatNumericValue,
  formatReferenceRange,
} from "./formatters";

describe("formatNumericValue", () => {
  it("formats integers without decimals and rounds floats to at most 2 decimals", () => {
    expect(formatNumericValue(100)).toBe("100");
    expect(formatNumericValue(5.4)).toBe("5.4");
    expect(formatNumericValue(5.456)).toBe("5.46");
    expect(formatNumericValue(5.0)).toBe("5");
  });

  it("formats decimals and grouping according to locale", () => {
    expect(formatNumericValue(5.8, "pt-BR")).toBe("5,8");
    expect(formatNumericValue(248000, "pt-BR")).toBe("248.000");
    expect(formatNumericValue(5.8, "en-US")).toBe("5.8");
    expect(formatNumericValue(248000, "en-US")).toBe("248,000");
  });
});

describe("formatDeltaValue and formatNetChangeValue", () => {
  it("formats signed deltas and percentage changes in active locale", () => {
    expect(formatDeltaValue(5.8, 5.6, "pt-BR")).toBe("+0,2");
    expect(formatDeltaValue(5.2, 5.6, "en-US")).toBe("-0.4");
    expect(formatNetChangeValue([{ value: 5.2 }, { value: 5.8 }], "pt-BR")).toBe("+0,6 (+11,5%)");
    expect(formatNetChangeValue([{ value: 5.2 }], "en-US")).toBeNull();
  });
});

describe("formatFullDate", () => {
  it("formats ISO dates in UTC for pt-BR and en-US", () => {
    expect(formatFullDate("2026-11-14", "en-US")).toBe("Nov 14, 2026");
    expect(formatFullDate("2026-11-14", "pt-BR")).toContain("2026");
    expect(formatFullDate("not-a-date", "en-US")).toBe("not-a-date");
  });
});

describe("formatReferenceRange", () => {
  it("formats bounded, lower-bounded, and upper-bounded intervals", () => {
    expect(formatReferenceRange(70, 99, { prefix: "Ref: ", unit: "mg/dL" })).toBe(
      "Ref: 70 – 99 mg/dL",
    );
    expect(formatReferenceRange(60, null, { unit: "mL/min" })).toBe("≥ 60 mL/min");
    expect(formatReferenceRange(null, 5.678, { prefix: "Ref: " })).toBe("Ref: ≤ 5.68");
    expect(formatReferenceRange(4.0, 5.6, { unit: "%", locale: "pt-BR" })).toBe("4 – 5,6 %");
  });

  it("returns configured emptyFallback when both bounds are null", () => {
    expect(formatReferenceRange(null, null)).toBeNull();
    expect(formatReferenceRange(null, null, { emptyFallback: "—" })).toBe("—");
  });

  it("respects formatNumbers: false for raw display intervals", () => {
    expect(formatReferenceRange(1.234, 5.678, { formatNumbers: false })).toBe("1.234 – 5.678");
  });
});

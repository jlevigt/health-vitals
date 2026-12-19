import { describe, expect, it } from "bun:test";
import { cn } from "./cn";

describe("cn", () => {
  it("merges conditional classes and ignores falsy values", () => {
    expect(cn("px-4", false && "hidden", undefined, null, "py-2")).toBe("px-4 py-2");
  });

  it("resolves conflicting Tailwind utilities keeping the last one", () => {
    expect(cn("px-4 text-sm", "px-6 text-xs")).toBe("px-6 text-xs");
  });
});

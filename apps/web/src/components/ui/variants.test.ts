import { describe, expect, it } from "bun:test";
import { badgeVariants, buttonVariants } from "./variants";

describe("buttonVariants", () => {
  it("applies primary md defaults with focus-visible ring", () => {
    const classes = buttonVariants();
    expect(classes).toContain("bg-primary");
    expect(classes).toContain("text-on-primary");
    expect(classes).toContain("px-4");
    expect(classes).toContain("focus-visible:ring-2");
  });

  it("supports secondary, ghost, danger, and icon variants", () => {
    expect(buttonVariants({ variant: "secondary" })).toContain("bg-surface-elevated");
    expect(buttonVariants({ variant: "ghost" })).toContain("bg-transparent");
    expect(buttonVariants({ variant: "danger" })).toContain("bg-error");
    expect(buttonVariants({ variant: "danger" })).toContain("hover:bg-error-hover");
    expect(buttonVariants({ variant: "danger" })).toContain("text-on-error");
    expect(buttonVariants({ size: "icon" })).toContain("p-2");
  });

  it("merges custom className overrides cleanly", () => {
    expect(buttonVariants({ className: "px-6" })).toContain("px-6");
    expect(buttonVariants({ className: "px-6" })).not.toContain("px-4");
  });
});

describe("badgeVariants", () => {
  it("maps semantic tones and sizes", () => {
    expect(badgeVariants({ tone: "success", size: "md" })).toContain("bg-success-container");
    expect(badgeVariants({ tone: "success", size: "md" })).toContain("text-xs");
    expect(badgeVariants({ tone: "warning" })).toContain("bg-warning-container");
    expect(badgeVariants({ tone: "error" })).toContain("bg-error-container");
    expect(badgeVariants({ tone: "primary" })).toContain("bg-primary-soft");
    expect(badgeVariants({ tone: "neutral" })).toContain("text-caption");
  });
});

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const BLOCKING_IMPACTS = new Set(["critical", "serious"]);

interface AxeViolationNodeSummary {
  target: string[];
  failureSummary?: string;
}

interface AxeViolationSummary {
  id: string;
  impact: string | null | undefined;
  help: string;
  nodes: AxeViolationNodeSummary[];
}

function formatViolations(violations: AxeViolationSummary[]): string {
  return violations
    .map((violation) => {
      const targets = violation.nodes
        .slice(0, 5)
        .map((node) => `  - ${node.target.join(" ")}`)
        .join("\n");
      return `[${violation.impact ?? "unknown"}] ${violation.id}: ${violation.help}\n${targets}`;
    })
    .join("\n");
}

async function expectNoBlockingA11yViolations(page: Page, routeLabel: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  const blocking = results.violations.filter((violation) =>
    BLOCKING_IMPACTS.has(violation.impact ?? ""),
  );

  expect(
    blocking,
    `Accessibility violations found on ${routeLabel}:\n${formatViolations(blocking)}`,
  ).toEqual([]);
}

test.describe("Automated WCAG accessibility checks (axe-core)", () => {
  test("has no critical or serious violations on /login", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoBlockingA11yViolations(page, "/login");
  });

  test("has no critical or serious violations on /files", async ({ page }) => {
    await page.goto("/files");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Exame_Perfil_Lipidico_Nov_2026.pdf")).toBeVisible();
    await expectNoBlockingA11yViolations(page, "/files");
  });

  test("has no critical or serious violations on /reports", async ({ page }) => {
    await page.goto("/reports");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Quest Diagnostics").first()).toBeVisible();
    await expectNoBlockingA11yViolations(page, "/reports");
  });

  test("has no critical or serious violations on /dashboard", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("#health-profiles-heading")).toBeVisible();
    await expect(page.locator("#detailed-trends-heading")).toBeVisible();
    await expect(page.locator(".recharts-surface").first()).toBeVisible();
    await expectNoBlockingA11yViolations(page, "/dashboard");
  });
});

import { expect, test } from "@playwright/test";
import { buildStandardLabReportPdf } from "../fixtures/pdfs/index.ts";

test.describe("Critical browser user flows", () => {
  test("registers, logs in, views dashboard profiles/charts, uploads synthetic PDF, and inspects reports", async ({
    page,
  }) => {
    const syntheticPdf = buildStandardLabReportPdf("playwright-e2e");

    // 1. Register
    await page.goto("/register");
    await expect(page.getByRole("heading", { level: 1, name: "Criar conta" })).toBeVisible();
    await page.getByLabel("E-mail").fill("e2e@example.com");
    await page.getByLabel("Senha", { exact: true }).fill("secure-pass-123");
    await page.getByRole("button", { name: "Criar conta" }).click();

    await expect(
      page.getByRole("heading", { level: 1, name: "Verifique sua caixa de entrada" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Voltar para o login" }).click();

    // 2. Login
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { level: 1, name: "Bem-vindo de volta" })).toBeVisible();
    await page.getByLabel("E-mail").fill("e2e@example.com");
    await page.getByLabel("Senha", { exact: true }).fill("secure-pass-123");
    await page.getByRole("button", { name: "Entrar" }).click();

    // 3. Dashboard: Health profiles & biomarker trend charts
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1, name: "Painel de Saúde" })).toBeVisible();
    await expect(page.getByText("Perfis Clínicos de Saúde")).toBeVisible();
    await expect(page.locator("#detailed-trends-heading")).toBeVisible();
    await expect(page.getByText("Fila de extração")).toBeVisible();
    await expect(page.getByText("Colesterol Total").first()).toBeVisible();
    await expect(page.locator(".recharts-surface").first()).toBeVisible();

    // Switch panel tabs
    await page.getByRole("tab", { name: "Metabolismo da Glicose" }).click();
    await expect(page.getByText("Glicemia em Jejum").first()).toBeVisible();

    await page.getByRole("tab", { name: "Função Renal" }).click();
    await expect(page.getByText("Creatinina").first()).toBeVisible();

    // 4. Files: Upload deterministic synthetic PDF
    await page.getByRole("link", { name: "Arquivos", exact: true }).click();
    await expect(page).toHaveURL(/\/files$/);
    await expect(page.getByRole("heading", { level: 1, name: "Arquivos" })).toBeVisible();
    await expect(page.getByText("Exame_Perfil_Lipidico_Nov_2026.pdf")).toBeVisible();

    await page.getByRole("button", { name: "Enviar arquivos" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await dialog.locator('input[type="file"]').setInputFiles({
      name: "synthetic_lab_report.pdf",
      mimeType: "application/pdf",
      buffer: syntheticPdf,
    });
    await expect(dialog.getByText("synthetic_lab_report.pdf")).toBeVisible();

    await dialog.getByRole("button", { name: "Enviar 1 arquivo" }).click();
    await expect(dialog.getByText("Envio concluído!")).toBeVisible();
    await dialog.getByRole("button", { name: "Concluir" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Exame_Perfil_Lipidico_Nov_2026.pdf")).toBeVisible();

    // 5. Reports: View extracted report & observations table
    await page.getByRole("link", { name: "Laudos", exact: true }).click();
    await expect(page).toHaveURL(/\/reports$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Laudos Laboratoriais" }),
    ).toBeVisible();
    await expect(page.getByText("Quest Diagnostics").first()).toBeVisible();

    // Expand first report row to inspect observations
    await page
      .getByRole("button", { name: /Lab_Report_/i })
      .first()
      .click();
    await expect(page.getByText("Observações extraídas")).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Exame" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Colesterol Total" }).first()).toBeVisible();
  });

  test("switches language between pt-BR and en-US and persists across reload", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("heading", { level: 1, name: "Bem-vindo de volta" })).toBeVisible();

    await page.getByRole("button", { name: "English (US)" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
    await expect(page.getByRole("heading", { level: 1, name: "Welcome back" })).toBeVisible();

    await page.getByLabel("Email").fill("i18n@example.com");
    await page.getByLabel("Password", { exact: true }).fill("secure-pass-123");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1, name: "Health Dashboard" })).toBeVisible();
    await expect(page.getByText("Clinical Health Profiles")).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
    await expect(page.getByRole("heading", { level: 1, name: "Health Dashboard" })).toBeVisible();

    await page.getByRole("button", { name: "Português (Brasil)" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("heading", { level: 1, name: "Painel de Saúde" })).toBeVisible();
  });

  test("supports responsive mobile viewport drawer navigation", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { level: 1, name: "Painel de Saúde" })).toBeVisible();

    const menuButton = page.getByRole("button", { name: "Abrir menu de navegação" });
    await expect(menuButton).toBeVisible();
    await expect(menuButton).toHaveAttribute("aria-expanded", "false");

    // Open mobile drawer and navigate to Files
    await menuButton.click();
    const closeButton = page.getByRole("button", { name: "Fechar menu de navegação" }).first();
    await expect(closeButton).toHaveAttribute("aria-expanded", "true");

    const drawerNav = page.getByRole("navigation", { name: "Espaço de Trabalho" });
    await expect(drawerNav).toBeVisible();
    await drawerNav.getByRole("link", { name: "Arquivos" }).click();

    await expect(page).toHaveURL(/\/files$/);
    await expect(page.getByRole("heading", { level: 1, name: "Arquivos" })).toBeVisible();
    await expect(menuButton).toHaveAttribute("aria-expanded", "false");

    // Reopen drawer and navigate to Reports
    await menuButton.click();
    await drawerNav.getByRole("link", { name: "Laudos" }).click();

    await expect(page).toHaveURL(/\/reports$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Laudos Laboratoriais" }),
    ).toBeVisible();
    await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  });
});

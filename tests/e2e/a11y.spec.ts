import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = [
  { name: "landing", path: "/" },
  { name: "demonstração", path: "/demo" },
  { name: "detalhe de exemplo", path: "/demo/monitors/loja-online" },
  { name: "página pública de exemplo", path: "/status/demo-loja-online" },
  { name: "página 404", path: "/rota-inexistente" },
] as const;

const THEMES = ["light", "dark"] as const;

test.describe("Acessibilidade (WCAG 2.2 AA)", () => {
  for (const theme of THEMES) {
    for (const pageUnderTest of PAGES) {
      test(`${pageUnderTest.name} no tema ${theme}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.addInitScript((value) => {
          window.localStorage.setItem("sentinelx-theme", value);
        }, theme);

        await page.goto(pageUnderTest.path);
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator("main").first()).toBeVisible();

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();

        const violations = results.violations.map(
          (violation) =>
            `${violation.id} (${violation.impact}): ${violation.nodes
              .map((node) => node.target.join(" "))
              .join(" | ")}`,
        );

        expect(violations).toEqual([]);
      });
    }
  }

  test("seletor de período e tabela do gráfico funcionam pelo teclado", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/status/demo-loja-online");

    const weekButton = page.getByRole("button", { name: "7 dias" });
    await weekButton.focus();
    await page.keyboard.press("Enter");
    await expect(weekButton).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("figure")).toContainText(
      "Tempo médio de resposta nos últimos 7 dias",
    );

    const tableButton = page.getByRole("button", { name: /tabela/i });
    await tableButton.focus();
    await page.keyboard.press("Space");
    await expect(
      page.getByRole("table", { name: /Tempo médio de resposta por período/ }),
    ).toBeVisible();
    await expect(tableButton).toHaveAttribute("aria-expanded", "true");
    await expect(tableButton).toBeFocused();
    await expect(tableButton).toHaveAccessibleName("Ocultar tabela");
  });
});

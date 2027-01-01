import { defineConfig } from "@playwright/test";

/**
 * Smoke tests ponta a ponta contra o build de produção servido pelo `vite preview`
 * (Worker + assets estáticos). O `pnpm test:e2e` já roda `pnpm build` antes.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  // Limita o paralelismo para o axe não competir por CPU com vários workers em máquinas grandes.
  workers: process.env.CI ? 2 : 4,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:4173",
    // Usa o Chrome já instalado (local e nos runners do GitHub Actions) em vez de
    // baixar o Chromium do Playwright, o que mantém o CI mais leve.
    channel: "chrome",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        browserName: "chromium",
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile-360",
      use: {
        browserName: "chromium",
        viewport: { width: 360, height: 800 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: "pnpm preview",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

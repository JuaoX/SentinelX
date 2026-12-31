import { expect, test, type Page } from "@playwright/test";

/** Nenhuma página pode criar rolagem horizontal, mesmo a 360 px. */
async function expectNoHorizontalOverflow(page: Page) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(hasOverflow).toBe(false);
}

test("landing mostra a proposta, os CTAs e navega para a demonstração", async ({ page }) => {
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) {
      apiRequests.push(pathname);
    }
  });

  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toContainText("Seu site caiu?");
  const login = page.getByRole("banner").getByRole("link", { name: "Entrar com GitHub" });
  await expect(login).toBeVisible();
  await expect(login).toHaveAttribute("href", "/api/auth/github");
  await expect(page.getByRole("banner").getByRole("link", { name: "Abrir painel" })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await page
    .getByRole("link", { name: /Ver demonstração/ })
    .first()
    .click();

  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { level: 1, name: "Painel de exemplo" })).toBeVisible();
  expect(apiRequests).toEqual(["/api/auth/me"]);
});

test("demonstração é estática, somente leitura e não chama a API", async ({ page }) => {
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) {
      apiRequests.push(pathname);
    }
  });

  await page.goto("/demo");

  await expect(page.getByRole("heading", { level: 1, name: "Painel de exemplo" })).toBeVisible();
  await expect(page.getByText("Dados de exemplo — somente leitura")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByRole("heading", { level: 2, name: "Site institucional" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Loja online" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Blog" })).toBeVisible();
  await expect(page.getByText("Incidente aberto há 18 min")).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /adicionar|editar|excluir|pausar|retomar|criar/i }),
  ).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  expect(apiRequests).toEqual([]);
});

test("rota desconhecida mostra a página 404 com volta para o início", async ({ page }) => {
  await page.goto("/endereco-que-nao-existe");

  await expect(
    page.getByRole("heading", { level: 1, name: "Página não encontrada" }),
  ).toBeVisible();
  const home = page.getByRole("link", { name: /Voltar para o início/i });
  await expect(home).toHaveAttribute("href", "/");
  await expectNoHorizontalOverflow(page);

  await home.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Seu site caiu?");
});

test("painel protegido redireciona para a landing com aviso sem sessão", async ({ page }) => {
  await page.goto("/app");

  await expect(page).toHaveURL(/\/\?erro=sessao$/);
  await expect(page.getByText("Sua sessão expirou")).toBeVisible();
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Entrar com GitHub" }),
  ).toBeVisible();
});

test("rotas de monitores também são protegidas sem sessão", async ({ page }) => {
  await page.goto("/app/monitors/new");

  await expect(page).toHaveURL(/\/\?erro=sessao$/);
  await expect(page.getByText("Sua sessão expirou")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Cadastrar monitor" })).toHaveCount(0);
});

test("tema escuro pode ser escolhido pelo menu e persiste ao recarregar", async ({ page }) => {
  await page.goto("/demo");

  const trigger = page.getByRole("button", { name: /Alterar tema/ });
  await trigger.click();
  await page.getByRole("menuitemradio", { name: "Escuro" }).click();

  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("button", { name: "Alterar tema (atual: Escuro)" })).toBeVisible();
});

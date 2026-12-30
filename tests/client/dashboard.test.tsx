import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { meQueryKey } from "@/client/features/auth/queries";
import { CSRF_HEADER_NAME } from "@/shared/constants";
import type { MonitorListResponse } from "@/shared/types";

import {
  apiError,
  findRequest,
  jsonResponse,
  mockApi,
  mockCsrfCookie,
  renderApp,
  TEST_USER,
} from "./test-utils";

const EMPTY_MONITORS: MonitorListResponse = {
  monitors: [],
  limits: { perUser: 5, globalActive: 30 },
};

function populatedMonitors(now: number): MonitorListResponse {
  return {
    monitors: [
      {
        id: "m1",
        name: "Site principal",
        url: "https://www.exemplo.com.br/status",
        isPaused: false,
        lastStatus: "up",
        lastCheckedAt: now - (3 * 60 + 5) * 1000,
      },
      {
        id: "m2",
        name: "Loja",
        url: "https://loja.exemplo.com.br",
        isPaused: false,
        lastStatus: "down",
        lastCheckedAt: now - (3 * 3600 + 5) * 1000,
      },
      {
        id: "m3",
        name: "Blog",
        url: "https://blog.exemplo.com.br",
        isPaused: true,
        lastStatus: "down",
        lastCheckedAt: now - (2 * 86400 + 5) * 1000,
      },
      {
        id: "m4",
        name: "Novo site",
        url: "https://novo.exemplo.com.br",
        isPaused: false,
        lastStatus: "unknown",
        lastCheckedAt: null,
      },
    ],
    limits: { perUser: 5, globalActive: 30 },
  };
}

function monitorCard(name: string): HTMLElement {
  const card = screen.getByRole("heading", { level: 2, name }).closest("li");
  if (!(card instanceof HTMLElement)) {
    throw new Error(`Card do monitor "${name}" não encontrado`);
  }
  return card;
}

describe("Rota protegida /app", () => {
  it("redireciona para a landing com aviso quando não há sessão", async () => {
    const fetchMock = mockApi({
      "GET /api/auth/me": () => jsonResponse({ user: null }),
    });
    const { router } = renderApp(["/app"]);

    expect(await screen.findByText("Sua sessão expirou")).toBeInTheDocument();
    expect(
      screen.getByText("Entre novamente com o GitHub para acessar o painel."),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.search).toBe("?erro=sessao");
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes("/api/monitors"))).toBe(
      false,
    );
  });

  it("mostra erro com nova tentativa quando /api/auth/me falha", async () => {
    mockApi({
      "GET /api/auth/me": () => apiError(500, "internal_error", "Erro interno do servidor."),
    });
    renderApp(["/app"]);

    expect(await screen.findByText("Não foi possível verificar sua sessão")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});

describe("DashboardPage", () => {
  it("lista os monitores com status, host e última verificação", async () => {
    const now = Date.now();
    mockApi({
      "GET /api/auth/me": () => jsonResponse({ user: TEST_USER }),
      "GET /api/monitors": () => jsonResponse(populatedMonitors(now)),
    });
    renderApp(["/app"]);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Seus monitores" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 2, name: "Site principal" }),
    ).toBeInTheDocument();

    expect(screen.getByText("4 de 5 monitores")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Menu da conta de maria" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(4);

    const principal = monitorCard("Site principal");
    expect(within(principal).getByText("No ar")).toBeInTheDocument();
    expect(within(principal).getByText("www.exemplo.com.br")).toBeInTheDocument();
    expect(within(principal).getByText("Última verificação há 3 min")).toBeInTheDocument();
    expect(within(principal).queryByText(/Pausado/)).not.toBeInTheDocument();

    const store = monitorCard("Loja");
    expect(within(store).getByText("Fora do ar")).toBeInTheDocument();
    expect(within(store).getByText("loja.exemplo.com.br")).toBeInTheDocument();
    expect(within(store).getByText("Última verificação há 3 h")).toBeInTheDocument();

    const blog = monitorCard("Blog");
    expect(within(blog).getByText("Pausado")).toBeInTheDocument();
    expect(within(blog).queryByText("Fora do ar")).not.toBeInTheDocument();
    expect(within(blog).getByText("blog.exemplo.com.br")).toBeInTheDocument();
    expect(within(blog).getByText("Pausado · última verificação há 2 dias")).toBeInTheDocument();
    expect(
      within(blog).getByText(/o tempo de pausa não conta na disponibilidade/),
    ).toBeInTheDocument();

    const fresh = monitorCard("Novo site");
    expect(within(fresh).getByText("Aguardando")).toBeInTheDocument();
    expect(within(fresh).getByText("Aguardando a primeira verificação")).toBeInTheDocument();
  });

  it("mostra o estado vazio com aviso de que o cadastro chega na próxima fase", async () => {
    mockApi({
      "GET /api/auth/me": () => jsonResponse({ user: TEST_USER }),
      "GET /api/monitors": () => jsonResponse(EMPTY_MONITORS),
    });
    renderApp(["/app"]);

    expect(await screen.findByText("Nenhum monitor por aqui ainda")).toBeInTheDocument();
    expect(screen.getByText("Cadastro de monitores em breve")).toBeInTheDocument();
    expect(screen.getByText("0 de 5 monitores")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver demonstração/i })).toHaveAttribute(
      "href",
      "/demo",
    );
    expect(
      screen.queryByRole("button", { name: /adicionar|novo monitor|criar/i }),
    ).not.toBeInTheDocument();
  });

  it("mostra erro da listagem e recupera ao tentar novamente", async () => {
    const now = Date.now();
    let monitorCalls = 0;
    mockApi({
      "GET /api/auth/me": () => jsonResponse({ user: TEST_USER }),
      "GET /api/monitors": () => {
        monitorCalls += 1;
        return monitorCalls === 1
          ? apiError(500, "internal_error", "Erro interno do servidor.")
          : jsonResponse(populatedMonitors(now));
      },
    });
    const user = userEvent.setup();
    renderApp(["/app"]);

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Não foi possível carregar seus monitores",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Erro interno do servidor.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "Site principal" }),
    ).toBeInTheDocument();
    expect(monitorCalls).toBe(2);
  });

  it("redireciona para o login quando a listagem responde 401", async () => {
    let meCalls = 0;
    mockApi({
      "GET /api/auth/me": () => {
        meCalls += 1;
        return jsonResponse({ user: meCalls === 1 ? TEST_USER : null });
      },
      "GET /api/monitors": () => apiError(401, "unauthorized", "Sessão inválida ou expirada."),
    });
    const { router } = renderApp(["/app"]);

    await waitFor(() => {
      expect(router.state.location.search).toBe("?erro=sessao");
    });
    expect(await screen.findByText("Sua sessão expirou")).toBeInTheDocument();
    expect(meCalls).toBeGreaterThanOrEqual(2);
  });

  it("sai da conta pelo menu, envia CSRF e limpa o cache privado", async () => {
    mockCsrfCookie("token-saida");
    const fetchMock = mockApi({
      "GET /api/auth/me": () => jsonResponse({ user: TEST_USER }),
      "GET /api/monitors": () => jsonResponse(EMPTY_MONITORS),
      "POST /api/auth/logout": () => jsonResponse(null, 204),
    });
    const user = userEvent.setup();
    const { queryClient } = renderApp(["/app"]);

    await screen.findByText("Nenhum monitor por aqui ainda");
    await user.click(screen.getByRole("button", { name: "Menu da conta de maria" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sair" }));

    const { request, init } = findRequest(fetchMock, "POST", "/api/auth/logout");
    expect(request.headers.get(CSRF_HEADER_NAME)).toBe("token-saida");
    expect(init?.credentials).toBe("same-origin");

    expect(
      await screen.findByRole("heading", { level: 1, name: /Seu site caiu\?/ }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Você saiu da sua conta.")).toBeInTheDocument();
    expect(queryClient.getQueryData(meQueryKey)).toEqual({ user: null });
    expect(queryClient.getQueryData(["monitors"])).toBeUndefined();
  });
});

import { describe, expect, it, vi } from "vitest";

import { ApiRequestError, apiRequest, readCookie } from "@/client/lib/api";
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/shared/constants";

import { apiError, createFetchMock, findRequest, jsonResponse } from "./test-utils";

describe("readCookie", () => {
  it("lê e decodifica o cookie pelo nome exato", () => {
    vi.spyOn(document, "cookie", "get").mockReturnValue(
      `outro=1; ${CSRF_COOKIE_NAME}=abc%20def; terceiro=3`,
    );

    expect(readCookie(CSRF_COOKIE_NAME)).toBe("abc def");
  });

  it("retorna null quando o cookie não existe", () => {
    vi.spyOn(document, "cookie", "get").mockReturnValue("outro=1");

    expect(readCookie(CSRF_COOKIE_NAME)).toBeNull();
  });

  it("mantém o valor bruto quando a codificação é inválida", () => {
    vi.spyOn(document, "cookie", "get").mockReturnValue(`${CSRF_COOKIE_NAME}=%E0%A4%A`);

    expect(readCookie(CSRF_COOKIE_NAME)).toBe("%E0%A4%A");
  });
});

describe("apiRequest", () => {
  it("faz GET com cookies da mesma origem e sem cabeçalho CSRF", async () => {
    const fetchMock = createFetchMock(() => jsonResponse({ status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);

    const data = await apiRequest<{ status: string }>("/api/health");

    expect(data).toEqual({ status: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { request, init } = findRequest(fetchMock, "GET", "/api/health");
    expect(request.headers.get("Accept")).toBe("application/json");
    expect(request.headers.has(CSRF_HEADER_NAME)).toBe(false);
    expect(init?.credentials).toBe("same-origin");
    expect(init?.body).toBeUndefined();
  });

  it("envia JSON e o token CSRF do cookie em métodos mutantes", async () => {
    vi.spyOn(document, "cookie", "get").mockReturnValue(`${CSRF_COOKIE_NAME}=token-123`);
    const fetchMock = createFetchMock(() => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest("/api/monitors", { method: "POST", body: { name: "Site" } });

    const { request } = findRequest(fetchMock, "POST", "/api/monitors");
    expect(request.headers.get(CSRF_HEADER_NAME)).toBe("token-123");
    expect(request.headers.get("Content-Type")).toBe("application/json");
    expect(await request.json()).toEqual({ name: "Site" });
  });

  it("não adiciona CSRF quando o cookie ainda não existe", async () => {
    vi.spyOn(document, "cookie", "get").mockReturnValue("");
    const fetchMock = createFetchMock(() => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest("/api/auth/logout", { method: "POST" });

    const { request } = findRequest(fetchMock, "POST", "/api/auth/logout");
    expect(request.headers.has(CSRF_HEADER_NAME)).toBe(false);
  });

  it("retorna undefined em respostas 204 sem corpo", async () => {
    const fetchMock = createFetchMock(() => jsonResponse(null, 204));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/api/auth/logout", { method: "POST" })).resolves.toBeUndefined();
  });

  it("converte erro JSON da API em ApiRequestError com código, mensagem e campos", async () => {
    const fetchMock = createFetchMock(() =>
      apiError(422, "validation_error", "Verifique os campos destacados.", {
        url: ["Informe uma URL válida."],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await apiRequest("/api/monitors", { method: "POST" }).catch((cause) => cause);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({
      status: 422,
      code: "validation_error",
      message: "Verifique os campos destacados.",
      fieldErrors: { url: ["Informe uma URL válida."] },
    });
  });

  it("usa mensagem padrão quando o erro não vem em JSON", async () => {
    const fetchMock = createFetchMock(
      () =>
        new Response("<html>erro</html>", {
          status: 500,
          headers: { "Content-Type": "text/html" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await apiRequest("/api/monitors").catch((cause) => cause);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({
      status: 500,
      code: "request_failed",
      message: "Algo deu errado. Tente novamente.",
    });
  });

  it("converte falha de rede em erro amigável com status 0", async () => {
    const fetchMock = createFetchMock(() => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", fetchMock);

    const error = await apiRequest("/api/monitors").catch((cause) => cause);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({
      status: 0,
      code: "network_error",
      message: "Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.",
    });
  });

  it("repassa AbortError sem convertê-lo em erro de rede", async () => {
    const fetchMock = createFetchMock(() => {
      throw new DOMException("Aborted", "AbortError");
    });
    vi.stubGlobal("fetch", fetchMock);

    const error = await apiRequest("/api/monitors").catch((cause) => cause);

    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe("AbortError");
  });

  it("valida a resposta com o schema informado", async () => {
    const fetchMock = createFetchMock(() => jsonResponse({ status: "inesperado" }));
    vi.stubGlobal("fetch", fetchMock);

    const parser = {
      safeParse(input: unknown) {
        if (
          typeof input === "object" &&
          input !== null &&
          "status" in input &&
          input.status === "ok"
        ) {
          return { success: true as const, data: input as { status: "ok" } };
        }
        return { success: false as const };
      },
    };

    const error = await apiRequest("/api/health", { schema: parser }).catch((cause) => cause);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 200, code: "invalid_response" });
  });
});

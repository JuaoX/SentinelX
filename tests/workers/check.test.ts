import { describe, expect, it, vi } from "vitest";

import { classifyFetchError, runMonitorCheck } from "@/server/services/check/executor";
import type { FetchLike } from "@/server/lib/fetch";

function cancelableStream(onCancel: () => void): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    pull() {
      // Mantém o stream aberto sem produzir dados.
    },
    cancel() {
      onCancel();
    },
  });
}

describe("executor de verificação", () => {
  it("considera 2xx como no ar, mede o tempo e envia GET anônimo sem redirecionamento automático", async () => {
    let clock = 1_000;
    const fetchImpl = vi.fn<FetchLike>(async () => {
      clock += 120;
      return new Response(null, { status: 200 });
    });

    const result = await runMonitorCheck("https://Example.com/status", {
      fetchImpl,
      now: () => clock,
    });

    expect(result).toEqual({
      status: "up",
      httpStatus: 200,
      responseTimeMs: 120,
      errorCode: null,
      checkedAt: 1_120,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://example.com/status");
    expect(init).toMatchObject({
      method: "GET",
      redirect: "manual",
      cache: "no-store",
    });
    const headers = new Headers(init?.headers);
    expect(headers.get("User-Agent")).toBe("SentinelX/1.0");
    expect(headers.get("Accept")).toContain("text/html");
    expect(headers.has("Cookie")).toBe(false);
    expect(headers.has("Authorization")).toBe(false);
  });

  it.each([200, 201, 204, 299])("aceita status final %i como no ar", async (status) => {
    const fetchImpl: FetchLike = async () => new Response(null, { status });
    const result = await runMonitorCheck("https://example.com", { fetchImpl });
    expect(result.status).toBe("up");
    expect(result.httpStatus).toBe(status);
    expect(result.errorCode).toBeNull();
  });

  it.each([300, 304, 399, 400, 404, 500, 503])(
    "considera status final %i como fora do ar com tempo medido",
    async (status) => {
      let clock = 5_000;
      const fetchImpl: FetchLike = async () => {
        clock += 75;
        return new Response(null, { status });
      };
      const result = await runMonitorCheck("https://example.com", {
        fetchImpl,
        now: () => clock,
      });
      expect(result).toEqual({
        status: "down",
        httpStatus: status,
        responseTimeMs: 75,
        errorCode: "http_status",
        checkedAt: 5_075,
      });
    },
  );

  it("segue até 3 redirecionamentos, revalidando cada destino e resolvendo URLs relativas", async () => {
    const responses = new Map<string, Response>([
      ["https://example.com/a", new Response(null, { status: 301, headers: { Location: "/b" } })],
      [
        "https://example.com/b",
        new Response(null, { status: 302, headers: { Location: "https://other.example.com/c" } }),
      ],
      [
        "https://other.example.com/c",
        new Response(null, { status: 307, headers: { Location: "//cdn.example.com/final" } }),
      ],
      ["https://cdn.example.com/final", new Response(null, { status: 200 })],
    ]);
    const requested: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      requested.push(url);
      const response = responses.get(url);
      if (!response) {
        throw new Error(`URL inesperada: ${url}`);
      }
      return response;
    };

    const result = await runMonitorCheck("https://example.com/a", { fetchImpl });

    expect(result.status).toBe("up");
    expect(result.httpStatus).toBe(200);
    expect(requested).toEqual([
      "https://example.com/a",
      "https://example.com/b",
      "https://other.example.com/c",
      "https://cdn.example.com/final",
    ]);
  });

  it("falha com too_many_redirects ao receber um 4º redirecionamento, sem uma 5ª requisição", async () => {
    const fetchImpl = vi.fn<FetchLike>(
      async () =>
        new Response(null, { status: 302, headers: { Location: "https://example.com/next" } }),
    );

    const result = await runMonitorCheck("https://example.com/start", { fetchImpl });

    expect(result).toMatchObject({
      status: "down",
      errorCode: "too_many_redirects",
      httpStatus: null,
      responseTimeMs: null,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("falha com invalid_redirect quando falta Location ou o destino não é http/https", async () => {
    const missing = await runMonitorCheck("https://example.com", {
      fetchImpl: async () => new Response(null, { status: 302 }),
    });
    expect(missing).toMatchObject({ status: "down", errorCode: "invalid_redirect" });

    const scheme = await runMonitorCheck("https://example.com", {
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { Location: "javascript:alert(1)" } }),
    });
    expect(scheme).toMatchObject({ status: "down", errorCode: "invalid_redirect" });

    const malformed = await runMonitorCheck("https://example.com", {
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { Location: "http://[endereco-invalido" } }),
    });
    expect(malformed).toMatchObject({ status: "down", errorCode: "invalid_redirect" });
  });

  it.each([
    "http://127.0.0.1/admin",
    "http://localhost/status",
    "http://169.254.169.254/latest/meta-data",
    "https://user:senha@example.com/",
    "http://example.com:8080/",
  ])("bloqueia redirecionamento para destino proibido %j sem acessá-lo", async (location) => {
    const fetchImpl = vi.fn<FetchLike>(
      async () => new Response(null, { status: 302, headers: { Location: location } }),
    );

    const result = await runMonitorCheck("https://example.com", { fetchImpl });

    expect(result).toMatchObject({ status: "down", errorCode: "blocked_url" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retorna blocked_url sem chamar fetch quando a URL inicial é proibida", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => new Response(null, { status: 200 }));
    for (const url of [
      "http://127.0.0.1",
      "http://localhost",
      "http://metadata.google.internal",
      "ftp://example.com",
    ]) {
      const result = await runMonitorCheck(url, { fetchImpl });
      expect(result).toMatchObject({ status: "down", errorCode: "blocked_url" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("descarta o corpo da resposta intermediária e da final", async () => {
    const cancels: string[] = [];
    let call = 0;
    const fetchImpl: FetchLike = async () => {
      call += 1;
      if (call === 1) {
        return new Response(
          cancelableStream(() => cancels.push("redirect")),
          {
            status: 302,
            headers: { Location: "https://example.com/final" },
          },
        );
      }
      return new Response(
        cancelableStream(() => cancels.push("final")),
        { status: 200 },
      );
    };

    const result = await runMonitorCheck("https://example.com", { fetchImpl });

    expect(result.status).toBe("up");
    expect(cancels).toEqual(["redirect", "final"]);
  });

  it("falha com timeout quando a requisição não responde dentro do orçamento", async () => {
    const fetchImpl: FetchLike = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });

    const result = await runMonitorCheck("https://example.com", {
      fetchImpl,
      timeoutMs: 40,
    });

    expect(result).toMatchObject({
      status: "down",
      httpStatus: null,
      responseTimeMs: null,
      errorCode: "timeout",
    });
  });

  it("aplica o timeout total de 10 s (orçamento) entre todos os redirecionamentos", async () => {
    const requested: string[] = [];
    const fetchImpl: FetchLike = async (input, init) => {
      const url = String(input);
      requested.push(url);
      if (requested.length === 1) {
        await new Promise((resolve) => setTimeout(resolve, 70));
        return new Response(null, {
          status: 302,
          headers: { Location: "https://example.com/lento" },
        });
      }
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    };

    const started = Date.now();
    const result = await runMonitorCheck("https://example.com", {
      fetchImpl,
      timeoutMs: 120,
    });
    const elapsed = Date.now() - started;

    expect(result).toMatchObject({ status: "down", errorCode: "timeout" });
    expect(requested).toEqual(["https://example.com/", "https://example.com/lento"]);
    expect(elapsed).toBeGreaterThanOrEqual(100);
    expect(elapsed).toBeLessThan(1_000);
  });

  it("mapeia erros de rede, TLS, timeout e desconhecidos para códigos seguros", async () => {
    const cases: Array<[unknown, string]> = [
      [new TypeError("fetch failed"), "network"],
      [new TypeError("TLS handshake failed"), "tls"],
      [new Error("certificate has expired"), "tls"],
      [new DOMException("Aborted", "AbortError"), "timeout"],
      ["falha estranha", "unknown"],
    ];

    for (const [error, code] of cases) {
      expect(classifyFetchError(error)).toBe(code);
      const result = await runMonitorCheck("https://example.com", {
        fetchImpl: async () => {
          throw error;
        },
      });
      expect(result).toMatchObject({
        status: "down",
        httpStatus: null,
        responseTimeMs: null,
        errorCode: code,
      });
    }
  });
});

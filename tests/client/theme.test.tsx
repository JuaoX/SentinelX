import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { ThemeMenu } from "@/client/components/theme-menu";
import { THEME_STORAGE_KEY, useTheme } from "@/client/lib/theme-context";
import { ThemeProvider } from "@/client/lib/theme-provider";

import { setPrefersDark } from "./test-utils";

function ThemeProbe() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <button type="button" onClick={() => setTheme("light")}>
        Mudar para claro
      </button>
      <button type="button" onClick={() => setTheme("dark")}>
        Mudar para escuro
      </button>
      <button type="button" onClick={() => setTheme("system")}>
        Mudar para sistema
      </button>
    </div>
  );
}

describe("ThemeProvider", () => {
  it("aplica o tema escuro, persiste no localStorage e atualiza a classe do documento", async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme")).toHaveTextContent("light");
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");

    await user.click(screen.getByRole("button", { name: "Mudar para escuro" }));

    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    await user.click(screen.getByRole("button", { name: "Mudar para claro" }));

    expect(screen.getByTestId("theme")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("lê a preferência salva ao iniciar", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("segue o tema do sistema quando a preferência é 'system'", () => {
    setPrefersDark(true);
    render(
      <ThemeProvider initialTheme="system">
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme")).toHaveTextContent("system");
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("usa o tema claro do sistema quando o sistema não pede escuro", () => {
    setPrefersDark(false);
    render(
      <ThemeProvider initialTheme="system">
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("ignora valor inválido salvo no localStorage e volta para 'system'", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "neon");
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme")).toHaveTextContent("system");
  });
});

describe("ThemeMenu", () => {
  it("abre o menu, troca para Escuro e anuncia o tema atual no botão", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initialTheme="light">
        <ThemeMenu />
      </ThemeProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Alterar tema (atual: Claro)" });
    await user.click(trigger);

    const darkOption = await screen.findByRole("menuitemradio", { name: /Escuro/ });
    await user.click(darkOption);

    expect(document.documentElement).toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(
      screen.getByRole("button", { name: "Alterar tema (atual: Escuro)" }),
    ).toBeInTheDocument();
  });
});

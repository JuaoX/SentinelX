import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";

import { GithubIcon } from "@/client/components/icons/github-icon";
import { Logo } from "@/client/components/logo";
import { ThemeMenu } from "@/client/components/theme-menu";
import { Button } from "@/client/components/ui/button";
import { useMe } from "@/client/features/auth/queries";
import { cn } from "@/client/lib/utils";

export interface PublicLayoutProps {
  /**
   * `auth`: consulta `/api/auth/me` para alternar entre "Entrar" e "Abrir painel" (landing).
   * `static`: nunca chama a API (demo e 404).
   */
  variant?: "auth" | "static";
  children: ReactNode;
}

function LoginLink({ shortOnMobile = true }: { shortOnMobile?: boolean }) {
  return (
    <Button asChild size="sm" className="h-11 px-4">
      <a href="/api/auth/github" aria-label="Entrar com GitHub">
        <GithubIcon className="size-4" />
        {shortOnMobile ? (
          <>
            <span className="sm:hidden">Entrar</span>
            <span className="hidden sm:inline">Entrar com GitHub</span>
          </>
        ) : (
          "Entrar com GitHub"
        )}
      </a>
    </Button>
  );
}

function PublicHeader({ variant }: { variant: "auth" | "static" }) {
  return (
    <header className="bg-background/80 supports-[backdrop-filter]:bg-background/65 sticky top-0 z-40 border-b backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo />

        <nav aria-label="Navegação principal" className="hidden items-center gap-1 md:flex">
          <Link
            to="/#como-funciona"
            className="text-muted-foreground hover:text-foreground hover:bg-accent/60 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
          >
            Como funciona
          </Link>
          <NavLink
            to="/demo"
            className={({ isActive }) =>
              cn(
                "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-accent/60",
              )
            }
          >
            Demonstração
          </NavLink>
        </nav>

        <div className="flex items-center gap-1.5">
          <ThemeMenu />
          {variant === "auth" ? <AuthHeaderAction /> : <LoginLink />}
        </div>
      </div>
    </header>
  );
}

function AuthHeaderAction() {
  const meQuery = useMe();

  if (meQuery.isPending) {
    return (
      <div
        aria-hidden="true"
        className="bg-muted h-11 w-24 animate-pulse rounded-lg motion-reduce:animate-none"
      />
    );
  }

  if (meQuery.data?.user) {
    return (
      <Button asChild size="sm" className="h-11 px-4">
        <Link to="/app">
          Abrir painel
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    );
  }

  return <LoginLink />;
}

function PublicFooter() {
  const footerLinkClass =
    "text-muted-foreground hover:text-foreground rounded-md text-sm transition-colors hover:underline hover:underline-offset-4";

  return (
    <footer className="bg-background border-t">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr]">
        <div className="max-w-sm space-y-4">
          <Logo />
          <p className="text-muted-foreground text-sm leading-relaxed">
            Monitoramento de sites simples e gratuito. Verificações a cada 5 minutos, histórico de
            incidentes e alertas no Discord.
          </p>
        </div>

        <nav aria-label="Links do produto">
          <h2 className="text-sm font-semibold">Produto</h2>
          <ul className="mt-3 space-y-2.5">
            <li>
              <Link to="/#recursos" className={footerLinkClass}>
                Recursos
              </Link>
            </li>
            <li>
              <Link to="/#como-funciona" className={footerLinkClass}>
                Como funciona
              </Link>
            </li>
            <li>
              <Link to="/demo" className={footerLinkClass}>
                Demonstração
              </Link>
            </li>
            <li>
              <Link to="/#perguntas" className={footerLinkClass}>
                Perguntas frequentes
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Links da conta">
          <h2 className="text-sm font-semibold">Conta</h2>
          <ul className="mt-3 space-y-2.5">
            <li>
              <a href="/api/auth/github" className={footerLinkClass}>
                Entrar com GitHub
              </a>
            </li>
            <li>
              <Link to="/app" className={footerLinkClass}>
                Abrir painel
              </Link>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-1 px-4 py-5 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© 2026 SentinelX. Projeto de portfólio, sem fins comerciais.</p>
          <p>Feito com Cloudflare Workers, D1 e React.</p>
        </div>
      </div>
    </footer>
  );
}

export function PublicLayout({ variant = "static", children }: PublicLayoutProps) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#conteudo"
        className="focus:bg-primary focus:text-primary-foreground sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>
      <PublicHeader variant={variant} />
      <main id="conteudo" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}

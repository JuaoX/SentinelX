import { ChevronDown, LoaderCircle, LogOut } from "lucide-react";
import { Link, Outlet, useNavigate, useOutletContext } from "react-router";
import { toast } from "sonner";

import { Logo } from "@/client/components/logo";
import { ThemeMenu } from "@/client/components/theme-menu";
import { ThemeRadioItems } from "@/client/components/theme-radio-items";
import { Button } from "@/client/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import type { ProtectedOutletContext } from "@/client/features/auth/protected-route";
import { useLogout } from "@/client/features/auth/queries";
import { UserAvatar } from "@/client/features/auth/user-avatar";

function UserMenu({ user }: { user: ProtectedOutletContext["user"] }) {
  const logout = useLogout();
  const navigate = useNavigate();

  function handleLogout() {
    logout.mutate(undefined, {
      onSuccess: () => {
        toast.success("Você saiu da sua conta.");
        navigate("/", { replace: true });
      },
      onError: (error) => {
        toast.error(
          error instanceof Error
            ? error.message
            : "Não foi possível sair da conta. Tente novamente.",
        );
      },
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-11 gap-2 px-2 sm:px-3"
          aria-label={`Menu da conta de ${user.login}`}
        >
          <UserAvatar src={user.avatarUrl} login={user.login} className="size-7" />
          <span className="hidden max-w-28 truncate text-sm font-medium sm:inline">
            {user.login}
          </span>
          <ChevronDown className="text-muted-foreground size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="flex items-center gap-2.5 px-3 py-2.5">
          <UserAvatar src={user.avatarUrl} login={user.login} className="size-9" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{user.name ?? user.login}</p>
            <p className="text-muted-foreground truncate text-xs">@{user.login}</p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground px-3 pt-1 pb-1.5 text-xs font-medium tracking-wide uppercase">
          Tema
        </DropdownMenuLabel>
        <ThemeRadioItems />
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" disabled={logout.isPending} onSelect={handleLogout}>
          {logout.isPending ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          ) : (
            <LogOut aria-hidden="true" />
          )}
          {logout.isPending ? "Saindo…" : "Sair"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Estrutura autenticada do painel: cabeçalho, menu do usuário com tema/sair e conteúdo. */
export function AppShell() {
  const { user } = useOutletContext<ProtectedOutletContext>();

  return (
    <div className="bg-background flex min-h-dvh flex-col">
      <a
        href="#conteudo"
        className="focus:bg-primary focus:text-primary-foreground sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>

      <header className="bg-background/80 supports-[backdrop-filter]:bg-background/65 sticky top-0 z-40 border-b backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo to="/app" />
            <span className="text-muted-foreground hidden text-sm sm:inline" aria-hidden="true">
              /
            </span>
            <span className="text-muted-foreground hidden text-sm font-medium sm:inline">
              Painel
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <ThemeMenu />
            <UserMenu user={user} />
          </div>
        </div>
      </header>

      <main
        id="conteudo"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6 sm:py-10"
      >
        <Outlet />
      </main>

      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-1 px-4 py-5 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© 2026 SentinelX. Projeto de portfólio, sem fins comerciais.</p>
          <p>
            <Link
              to="/"
              className="hover:text-foreground rounded-md transition-colors hover:underline"
            >
              Página inicial
            </Link>
          </p>
        </div>
      </footer>
    </div>
  );
}

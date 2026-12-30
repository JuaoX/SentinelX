import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Link, Navigate, Outlet, useLocation } from "react-router";

import { ErrorState } from "@/client/components/error-state";
import { Logo } from "@/client/components/logo";
import { Button } from "@/client/components/ui/button";
import type { UserDto } from "@/shared/types";

import { meQueryKey, useMe } from "./queries";

export interface ProtectedOutletContext {
  user: UserDto;
}

function SessionLoading() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4">
      <Logo />
      <div role="status" aria-live="polite" className="flex items-center gap-2.5">
        <LoaderCircle className="text-primary size-5 animate-spin" aria-hidden="true" />
        <span className="text-muted-foreground text-sm font-medium">Verificando sua sessão…</span>
      </div>
    </div>
  );
}

/**
 * Porteiro das rotas autenticadas. A decisão depende sempre de `/api/auth/me`
 * (cookie HttpOnly validado no servidor); nunca de dados guardados no navegador.
 */
export function ProtectedRoute() {
  const meQuery = useMe();
  const queryClient = useQueryClient();
  const location = useLocation();

  if (meQuery.isPending) {
    return <SessionLoading />;
  }

  if (meQuery.isError) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
        <Logo />
        <ErrorState
          className="w-full max-w-lg"
          title="Não foi possível verificar sua sessão"
          description="Não conseguimos falar com o servidor para confirmar seu login. Verifique sua conexão e tente novamente."
          onRetry={() => {
            void queryClient.invalidateQueries({ queryKey: meQueryKey });
            void meQuery.refetch();
          }}
          isRetrying={meQuery.isFetching}
        />
        <Button asChild variant="ghost">
          <Link to="/">Voltar para o início</Link>
        </Button>
      </div>
    );
  }

  if (!meQuery.data.user) {
    return <Navigate to="/?erro=sessao" replace state={{ from: location.pathname }} />;
  }

  return <Outlet context={{ user: meQuery.data.user } satisfies ProtectedOutletContext} />;
}
